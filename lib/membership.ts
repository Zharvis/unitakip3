// The membership module (see docs/CONTEXT.md, "Membership"): a Student's place in a Group or a
// Club. A Student has at most one Group, and joining a Group moves them out of their old one, like
// changing class; joining a Club adds to their Clubs. Groups and Clubs share one model, told apart
// by their kind (docs/adr/0001-clubs-share-the-group-model.md).
//
// Commands turn the database functions' error contracts into user-facing errors (UserError), so
// Server Actions only check the role, read the form and call one command. Each returns how many
// Students changed. The SQL functions enforce the kind rules (see supabase/migrations, latest
// definition of set_student_group and set_student_clubs, and supabase/tests).
//
// Every function takes the caller's Supabase client: RLS decides what it may do.

import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, check, throwFor } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import type { GroupKind } from "@/lib/group-kind";

type Client = SupabaseClient<Database>;

/** A membership row as read through `group_members(group_id, group_kind)`. */
export type Membership = { group_id: number; group_kind: GroupKind };

// An unknown student (deleted meanwhile, or a hand-made request) fails the foreign key.
const UNKNOWN_STUDENT = { "23503": "errors.invalidSelection" } as const;

// ── Commands ─────────────────────────────────────────────────

/**
 * Adds students to a Group or a Club. Joining a Group moves each student out of their old one,
 * all or nothing; a Club just gains the members it didn't have. `group` is as read from
 * `groups`, so its kind is the real one.
 */
export async function join(supabase: Client, group: { id: number; kind: GroupKind }, studentIds: number[]): Promise<number> {
  if (group.kind === "group") return setGroupOf(supabase, studentIds, group.id);
  const { data, error } = await supabase
    .from("group_members")
    .upsert(studentIds.map((student_id) => ({ group_id: group.id, student_id })), { ignoreDuplicates: true })
    .select("student_id");
  throwFor(error, UNKNOWN_STUDENT);
  return data!.length;
}

/** Removes students from a Group or a Club. Students who weren't members are skipped. */
export async function leave(supabase: Client, groupId: number, studentIds: number[]): Promise<number> {
  const { data } = check(
    await supabase.from("group_members").delete().eq("group_id", groupId).in("student_id", studentIds).select("student_id"),
  );
  return data.length;
}

/** Sets the student's one Group, moving them out of their old one, or clears it (null). */
export async function setGroup(supabase: Client, studentId: number, groupId: number | null): Promise<number> {
  return setGroupOf(supabase, [studentId], groupId);
}

/** Sets the student's Clubs to exactly `clubIds`. Their Group is left alone. */
export async function setClubs(supabase: Client, studentId: number, clubIds: number[]): Promise<number> {
  const { data, error } = await supabase.rpc("set_student_clubs", { p_student: studentId, p_clubs: clubIds });
  throwFor(error, { "22023": "errors.invalidClub", ...UNKNOWN_STUDENT });
  return data ? 1 : 0;
}

async function setGroupOf(supabase: Client, studentIds: number[], groupId: number | null): Promise<number> {
  const { data, error } = await supabase.rpc("set_student_group", { p_students: studentIds, p_group: groupId });
  throwFor(error, { "22023": "errors.invalidGroup", ...UNKNOWN_STUDENT });
  return data!;
}

// ── Reads ────────────────────────────────────────────────────

/** The student's Group among their memberships, if any. Clubs don't count. */
export function groupOf(memberships: readonly Membership[]): number | null {
  return memberships.find((m) => m.group_kind === "group")?.group_id ?? null;
}

// ── Being replaced ───────────────────────────────────────────

/**
 * What saving the student page's Clubs section changes. (Its Groups section is a single picker
 * that calls `set_student_group`, so only Clubs use this.) Only the `offered` ids (the Clubs) are
 * touched: memberships outside them, such as the student's Group, stay, and checking an id the
 * section doesn't offer is rejected.
 */
export function membershipChange({
  offered,
  have,
  wanted,
}: {
  offered: number[];
  have: number[];
  wanted: number[];
}): { add: number[]; remove: number[] } {
  const inSection = new Set(offered);
  const want = new Set(wanted);
  for (const id of want) if (!inSection.has(id)) throw new UserError("errors.invalidClub");
  const current = new Set(have.filter((id) => inSection.has(id)));
  return {
    add: [...want].filter((id) => !current.has(id)),
    remove: [...current].filter((id) => !want.has(id)),
  };
}

/** Old name of `join`. */
export const addToGroup = join;
