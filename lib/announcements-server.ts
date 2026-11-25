// Core Announcements server-only data layer (ADR 0006).
// Reads and writes go through the viewer's RLS-scoped Supabase client; author display names are
// resolved via the service-role client (selecting only `id, full_name`) because `profiles` RLS
// hides Staff profiles from Student accounts.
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
import { ANNOUNCEMENT_POSTED_KIND } from "@/lib/notifications";
import {
  adminClient,
  sendNotification,
  type AdminOptions,
  type SendNotificationOptions,
} from "@/lib/notifications-server";
import type { Supabase } from "@/lib/supabase";
import { localDayKey } from "@/lib/time";

export type AnnouncementRow = Tables<"announcements">;

type AnnouncementWithGroupRow = Pick<
  AnnouncementRow,
  "id" | "title" | "body" | "audience_type" | "group_id" | "show_until" | "created_at" | "updated_at" | "created_by"
> & {
  groups: AnnouncementGroupRef | null;
};

/**
 * Lists active Announcements visible to the signed-in viewer, newest first (`created_at desc, id desc`),
 * with Group/Club metadata and author display names resolved.
 */
export async function listAnnouncements(
  supabase: Supabase,
  options?: AdminOptions,
): Promise<AnnouncementView[]> {
  const today = localDayKey(new Date());
  const { data } = check(
    await supabase
      .from("announcements")
      .select(
        "id, title, body, audience_type, group_id, show_until, created_at, updated_at, created_by, groups (id, name, color, kind)",
      )
      .or(`show_until.is.null,show_until.gte.${today}`)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false }),
  );

  const rows = data as unknown as AnnouncementWithGroupRow[];
  if (rows.length === 0) return [];

  const authorIds = [...new Set(rows.map((r) => r.created_by).filter((id): id is string => id !== null))];
  const authorNames = new Map<string, string>();

  if (authorIds.length > 0) {
    const { data: profiles } = check(
      await adminClient(options).from("profiles").select("id, full_name").in("id", authorIds),
    );
    for (const p of profiles) {
      const name = p.full_name.trim();
      if (name) authorNames.set(p.id, name);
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
 * Validates and posts a new Announcement using the caller's RLS-scoped Supabase client (Staff only),
 * then delivers shell-aware Core Notifications and schedules asynchronous Web Push to its audience.
 */
export async function createAnnouncement(
  supabase: Supabase,
  input: AnnouncementInput,
  options?: SendNotificationOptions,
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

  await notifyAnnouncementPosted(row, groupMeta, options);
  return row;
}

async function notifyAnnouncementPosted(
  row: AnnouncementRow,
  groupMeta: Pick<AnnouncementGroupRef, "name" | "kind"> | null,
  options?: SendNotificationOptions,
): Promise<void> {
  const settleKey = announcementSettleKey(row.id);
  const excludeUserId = row.created_by ?? undefined;
  const params =
    row.audience_type === "group" && groupMeta
      ? { title: row.title, groupName: groupMeta.name, groupKind: groupMeta.kind }
      : { title: row.title };

  const base = {
    module: "core",
    kind: ANNOUNCEMENT_POSTED_KIND.id,
    kindMeta: ANNOUNCEMENT_POSTED_KIND,
    params,
    settleKey,
  } as const;

  const targets: Array<{
    audience:
      | { type: "all_staff" }
      | { type: "all_students" }
      | { type: "group"; groupId: number };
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
    await sendNotification({ ...base, ...target }, options);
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
