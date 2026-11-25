// Core Announcements server-only data layer (ADR 0006).
// Reads and writes go through the viewer's RLS-scoped Supabase client; author display names are
// resolved via the service-role client (selecting only `id, full_name`) because `profiles` RLS
// hides Staff profiles from Student accounts.
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import {
  validateAnnouncementEditInput,
  validateAnnouncementInput,
  type AnnouncementEditInput,
  type AnnouncementGroupRef,
  type AnnouncementInput,
  type AnnouncementView,
} from "@/lib/announcements";
import type { Tables } from "@/lib/database.types";
import { adminClient, type AdminOptions } from "@/lib/notifications-server";
import type { Supabase } from "@/lib/supabase";

export type AnnouncementRow = Tables<"announcements">;

type AnnouncementWithGroupRow = Pick<
  AnnouncementRow,
  "id" | "title" | "body" | "audience_type" | "group_id" | "created_at" | "updated_at" | "created_by"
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
  const { data } = check(
    await supabase
      .from("announcements")
      .select(
        "id, title, body, audience_type, group_id, created_at, updated_at, created_by, groups (id, name, color, kind)",
      )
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
    authorName: row.created_by ? (authorNames.get(row.created_by) ?? null) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

/**
 * Validates and posts a new Announcement using the caller's RLS-scoped Supabase client (Staff only).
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
    })
    .select("*")
    .single();

  throwFor(res.error, { "23503": "errors.pickGroup" });
  return check(res).data;
}

/**
 * Validates and updates an Announcement's title and body in place using the caller's RLS-scoped
 * Supabase client (Staff only). Audience is immutable and editing never sends a Notification.
 */
export async function updateAnnouncement(
  supabase: Supabase,
  id: number,
  input: AnnouncementEditInput,
): Promise<AnnouncementRow> {
  const validId = idArg(id);
  const valid = validateAnnouncementEditInput(input);
  const res = await supabase
    .from("announcements")
    .update({
      title: valid.title,
      body: valid.body,
    })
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
