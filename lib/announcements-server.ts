// Core Announcements server-only data layer (ADR 0006).
// Reads and writes go through the viewer's RLS-scoped Supabase client; author display names are
// resolved through the `announcement_author_names` RPC (which enforces active & audience visibility)
// so inbox reads never require `SUPABASE_SECRET_KEY`.
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import {
  announcementInboxLink,
  announcementSettleKey,
  validateAnnouncementEditInput,
  validateAnnouncementInput,
  type AnnouncementEditInput,
  type AnnouncementGroupRef,
  type AnnouncementInput,
  type AnnouncementView,
  type FacilityDateOptions,
} from "@/lib/announcements";
import type { Tables } from "@/lib/database.types";
import { createNotificationSender } from "@/lib/notification-sender";
import { ANNOUNCEMENT_POSTED_KIND, coreNotifications } from "@/lib/notifications";
import type { NotificationAudience } from "@/lib/notifications-server";
import type { Supabase } from "@/lib/supabase";
import { localDayKey } from "@/lib/time";

export type AnnouncementRow = Tables<"announcements">;

/** The Core's own Notification sender, bound to `coreNotifications`. */
const coreSender = createNotificationSender(coreNotifications);

type AnnouncementWithGroupRow = Pick<
  AnnouncementRow,
  "id" | "title" | "body" | "audience_type" | "group_id" | "show_until" | "created_at" | "updated_at" | "created_by"
> & {
  groups: AnnouncementGroupRef | null;
};

const ANNOUNCEMENT_COLUMNS =
  "id, title, body, audience_type, group_id, show_until, created_at, updated_at, created_by, groups (id, name, color, kind)";

/**
 * Lists active Announcements visible to the signed-in viewer, newest first (`created_at desc, id
 * desc`), with Group/Club metadata and author display names resolved. For a Student account
 * (`student`), the only kind of User who dismisses (docs/CONTEXT.md, "Announcement"), leaves out
 * the ones it dismissed.
 */
export async function listAnnouncements(
  supabase: Supabase,
  { student = false }: { student?: boolean } = {},
): Promise<AnnouncementView[]> {
  const today = localDayKey(new Date());
  const query = student
    ? supabase
        .from("announcements")
        .select(`${ANNOUNCEMENT_COLUMNS}, announcement_dismissals (announcement_id)`)
        // RLS shows the viewer only their own dismissals, so this keeps what they haven't dismissed.
        .is("announcement_dismissals", null)
    : supabase.from("announcements").select(ANNOUNCEMENT_COLUMNS);
  const { data } = check(
    await query
      .or(`show_until.is.null,show_until.gte.${today}`)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false }),
  );

  const rows = data as unknown as AnnouncementWithGroupRow[];
  if (rows.length === 0) return [];

  const authorNames = new Map<string, string>();
  const authoredAnnouncementIds = rows.filter((r) => r.created_by !== null).map((r) => r.id);

  if (authoredAnnouncementIds.length > 0) {
    const { data: profiles } = check(
      await supabase.rpc("announcement_author_names", {
        p_announcement_ids: authoredAnnouncementIds,
      }),
    );
    for (const p of profiles) {
      const name = p.full_name.trim();
      if (name) authorNames.set(p.user_id, name);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    audienceType: row.audience_type,
    group: row.groups ?? null,
    showUntil: row.show_until,
    authorName: row.created_by ? (authorNames.get(row.created_by) ?? null) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

/**
 * Dismisses an Announcement for the signed-in Student account only: it no longer shows pinned for
 * it, on Home or in the inbox. Dismissing again is harmless; one it can't read, or any dismissal by
 * someone who isn't a Student account (RLS refuses it), is not found.
 */
export async function dismissAnnouncement(supabase: Supabase, id: number): Promise<void> {
  const res = await supabase
    .from("announcement_dismissals")
    .upsert({ announcement_id: idArg(id) }, { onConflict: "user_id,announcement_id", ignoreDuplicates: true });
  throwFor(res.error, { "42501": "announcements.errors.notFound", "23503": "announcements.errors.notFound" });
}

/**
 * Validates and posts a new Announcement using the caller's RLS-scoped Supabase client (Staff only),
 * then sends its shell-aware Core Notification through the Core sender. Sending is best-effort: a
 * send failure is logged and never fails the post.
 */
export async function createAnnouncement(
  supabase: Supabase,
  input: AnnouncementInput,
): Promise<AnnouncementRow> {
  const valid = validateAnnouncementInput(input);
  const res = await supabase
    .from("announcements")
    .insert({
      title: valid.title,
      body: valid.body,
      audience_type: valid.audienceType,
      group_id: valid.groupId,
      show_until: valid.showUntil,
    })
    .select("*, groups (name, kind)")
    .single();

  throwFor(res.error, { "23503": "errors.pickGroup" });
  const { groups: groupMeta, ...row } = check(res).data as AnnouncementRow & {
    groups: Pick<AnnouncementGroupRef, "name" | "kind"> | null;
  };

  await notifyAnnouncementPosted(row, groupMeta);
  return row;
}

async function notifyAnnouncementPosted(
  row: AnnouncementRow,
  groupMeta: Pick<AnnouncementGroupRef, "name" | "kind"> | null,
): Promise<void> {
  const settleKey = announcementSettleKey(row.id);
  const excludeUserId = row.created_by ?? undefined;
  const params =
    row.audience_type === "group" && groupMeta
      ? { title: row.title, groupName: groupMeta.name, groupKind: groupMeta.kind }
      : { title: row.title };

  const base = { kind: ANNOUNCEMENT_POSTED_KIND.id, params, settleKey };

  const targets: Array<{
    audience: NotificationAudience;
    link: string;
    excludeUserId?: string;
  }> = [];

  if (row.audience_type === "everyone" || row.audience_type === "all_staff") {
    targets.push({
      audience: { type: "all_staff" },
      excludeUserId,
      link: announcementInboxLink("staff", row.id),
    });
  }
  if (row.audience_type === "everyone" || row.audience_type === "all_students") {
    targets.push({
      audience: { type: "all_students" },
      link: announcementInboxLink("student", row.id),
    });
  }
  if (row.audience_type === "group" && row.group_id !== null) {
    targets.push({
      audience: { type: "group", groupId: row.group_id },
      link: announcementInboxLink("student", row.id),
    });
  }

  for (const target of targets) {
    await coreSender.send({ ...base, ...target, facilityId: row.facility_id });
  }
}

/**
 * Validates and updates an Announcement's title, body, and optional "Show until" date in place
 * using the caller's RLS-scoped Supabase client (Staff only). Audience is immutable and editing
 * never sends a Notification.
 */
export async function updateAnnouncement(
  supabase: Supabase,
  id: number,
  input: AnnouncementEditInput,
  options?: FacilityDateOptions,
): Promise<AnnouncementRow> {
  const validId = idArg(id);
  const existing = await supabase
    .from("announcements")
    .select("show_until")
    .eq("id", validId)
    .maybeSingle();

  check(existing);
  if (!existing.data) throw new UserError("announcements.errors.notFound");

  const valid = validateAnnouncementEditInput(input, {
    ...options,
    unchangedFrom: existing.data.show_until,
  });
  const patch: { title: string; body: string; show_until?: string | null } = {
    title: valid.title,
    body: valid.body,
  };
  if (input.showUntil !== undefined) {
    patch.show_until = valid.showUntil;
  }

  const res = await supabase
    .from("announcements")
    .update(patch)
    .eq("id", validId)
    .select("*")
    .maybeSingle();

  check(res);
  if (!res.data) throw new UserError("announcements.errors.notFound");
  return res.data;
}

/**
 * Removes an Announcement using the caller's RLS-scoped Supabase client (Staff only).
 */
export async function deleteAnnouncement(supabase: Supabase, id: number): Promise<void> {
  const validId = idArg(id);
  const res = await supabase
    .from("announcements")
    .delete()
    .eq("id", validId)
    .select("id")
    .maybeSingle();

  check(res);
  if (!res.data) throw new UserError("announcements.errors.notFound");
}
