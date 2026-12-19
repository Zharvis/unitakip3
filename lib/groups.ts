// The Group, Club and Membership module (see docs/CONTEXT.md, "Group", "Club" and "Membership",
// and docs/adr/0001-clubs-share-the-group-model.md). Groups and Clubs share one table told apart
// by `kind` (fixed at creation). A Student belongs to at most one Group — joining another moves
// them out of their old one, like changing class — and to any number of Clubs.
//
//   import * as groups from "@/lib/groups";
//   const id = await groups.create(supabase, "group", { name: "Study hall A", color: "#4b853e" });
//   const { count, group } = await groups.join(supabase, id, [studentId]);
//
// Every function takes the caller's Supabase client: RLS decides who may read or change Groups,
// Clubs (admins) and Memberships (staff). SQL functions (`set_student_group`, `set_student_clubs`)
// enforce the kind rules; this module validates untrusted inputs and turns database error
// contracts into UserErrors.
import "server-only";
import { cache } from "react";
import { UserError, check, idArg, parsePublicId, throwFor } from "@/lib/action";
import { KIND, isGroupKind, type GroupKind } from "@/lib/group-kind";
import { GENERATED_PUBLIC_ID, type Supabase } from "@/lib/supabase";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const ID_CHUNK_SIZE = 200;

const GROUP_ERRORS = {
  "23505": "errors.exists",
  "23514": "errors.nameRequired",
} as const;

// An unknown student (deleted meanwhile, or a hand-made request) fails the foreign key.
const UNKNOWN_STUDENT = {
  "23503": "errors.invalidSelection",
} as const;

export type GroupInput = {
  name: string;
  color?: string | null;
  description?: string | null;
};

export type GroupSummary = {
  id: number;
  publicId: string;
  name: string;
  kind: GroupKind;
};

export type GroupListItem = {
  id: number;
  publicId: string;
  name: string;
  color: string | null;
  description: string | null;
  memberCount: number;
};

export type GroupMember = {
  id: number;
  publicId: string;
  firstName: string;
  lastName: string;
  /** The member's own Group id, or null when they belong to no Group. */
  groupId: number | null;
};

export type GroupDetail = {
  id: number;
  publicId: string;
  kind: GroupKind;
  name: string;
  color: string | null;
  description: string | null;
  members: GroupMember[];
};

/** A membership row as read through `group_members(group_id, group_kind)`. */
export type Membership = {
  group_id: number;
  group_kind: GroupKind;
};

export type MembershipChange = {
  count: number;
  group: GroupSummary;
};

function parseGroupKind(kind: unknown): GroupKind {
  if (!isGroupKind(kind)) throw new UserError("errors.invalidSelection");
  return kind;
}

function parseGroupInput(input: GroupInput): { name: string; color: string | null; description: string | null } {
  const name = input.name.trim();
  if (!name) throw new UserError("errors.nameRequired");
  const color = input.color?.trim() || null;
  if (color !== null && !HEX_COLOR.test(color)) throw new UserError("errors.invalidSelection");
  const description = input.description?.trim() || null;
  return { name, color, description };
}

function chunkIds(ids: readonly number[], size = ID_CHUNK_SIZE): number[][] {
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size));
  return chunks;
}

async function resolveGroup(supabase: Supabase, groupId: number): Promise<GroupSummary> {
  const { data } = check(
    await supabase.from("groups").select("id, public_id, name, kind").eq("id", idArg(groupId)).maybeSingle(),
  );
  if (!data) throw new UserError("errors.invalidSelection");
  return { id: data.id, publicId: data.public_id, name: data.name, kind: data.kind };
}

async function setGroupOf(supabase: Supabase, studentIds: number[], groupId: number | null): Promise<number> {
  // set_student_group takes null to only leave the old Group; generated RPC argument types are
  // never nullable, so the null is cast through.
  const { data, error } = await supabase.rpc("set_student_group", {
    p_students: studentIds,
    p_group: groupId as number,
  });
  throwFor(error, { "22023": "errors.invalidGroup", ...UNKNOWN_STUDENT });
  return data!;
}

// ── Reads ────────────────────────────────────────────────────

/**
 * The Groups and Clubs (one table, told apart by `kind`), by name, as screens label and pick them.
 * Memoised per request with React's `cache()` (keyed by the client, which `getSupabase()` shares
 * within a request): the layout, the page and any module can each read it and make one query.
 * Outside a render (Server Actions) every call queries. RLS scopes it: staff read all, a Student
 * account only its own Group and Clubs.
 */
const getGroupsCached = cache(async (supabase: Supabase, facilityId: number | undefined) => {
  let query = supabase.from("groups").select("id, public_id, name, color, kind");
  if (facilityId !== undefined) query = query.eq("facility_id", idArg(facilityId));
  const { data } = check(await query.order("name"));
  return data.map((g) => ({
    id: g.id,
    publicId: g.public_id,
    name: g.name,
    color: g.color,
    kind: g.kind,
  }));
});

export function getGroups(supabase: Supabase, facilityId?: number) {
  return getGroupsCached(supabase, facilityId);
}

/** Lists Groups or Clubs of `kind`, by name, with their Core fields and member counts. */
export async function list(supabase: Supabase, kind: GroupKind): Promise<GroupListItem[]> {
  const groupKind = parseGroupKind(kind);
  const { data } = check(
    await supabase
      .from("groups")
      .select("id, public_id, name, color, description, group_members(count)")
      .eq("kind", groupKind)
      .order("name"),
  );
  return data.map((g) => ({
    id: g.id,
    publicId: g.public_id,
    name: g.name,
    color: g.color,
    description: g.description,
    memberCount: g.group_members[0]?.count ?? 0,
  }));
}

/**
 * Loads one Group or Club of `kind` with its members (and each member's own Group id).
 * Returns null if no Group or Club of `kind` with `id` is visible.
 */
export async function detail(supabase: Supabase, kind: GroupKind, id: number): Promise<GroupDetail | null> {
  const groupKind = parseGroupKind(kind);
  return loadDetail(supabase, groupKind, { column: "id", value: idArg(id) });
}

/**
 * Resolves a Group or Club of `kind` by its URL `public_id` with its members. Returns null for
 * malformed IDs, wrong kind, missing rows, or rows hidden by RLS.
 */
export async function detailByPublicId(
  supabase: Supabase,
  kind: GroupKind,
  publicId: string,
): Promise<GroupDetail | null> {
  const groupKind = parseGroupKind(kind);
  const parsed = parsePublicId(publicId);
  if (parsed === null) return null;
  return loadDetail(supabase, groupKind, { column: "public_id", value: parsed });
}

async function loadDetail(
  supabase: Supabase,
  groupKind: GroupKind,
  lookup: { column: "id"; value: number } | { column: "public_id"; value: string },
): Promise<GroupDetail | null> {
  const query = supabase
    .from("groups")
    .select(
      "id, public_id, kind, name, color, description, group_members(student:students(id, public_id, first_name, last_name, group_members(group_id, group_kind)))",
    )
    .eq("kind", groupKind);
  const { data } = check(
    await (lookup.column === "id" ? query.eq("id", lookup.value) : query.eq("public_id", lookup.value)).maybeSingle(),
  );
  if (!data) return null;
  const members: GroupMember[] = data.group_members.flatMap((m) =>
    m.student
      ? [
          {
            id: m.student.id,
            publicId: m.student.public_id,
            firstName: m.student.first_name,
            lastName: m.student.last_name,
            groupId: groupKind === "club" ? groupOf(m.student.group_members) : data.id,
          },
        ]
      : [],
  );
  return {
    id: data.id,
    publicId: data.public_id,
    kind: data.kind,
    name: data.name,
    color: data.color,
    description: data.description,
    members,
  };
}

/** The student's Group among their memberships, if any. Clubs don't count. */
export function groupOf(memberships: readonly Membership[]): number | null {
  return memberships.find((m) => m.group_kind === "group")?.group_id ?? null;
}

// ── Group and Club commands ──────────────────────────────────

/** Creates a Group or Club of `kind` and returns its id. */
export async function create(supabase: Supabase, kind: GroupKind, input: GroupInput): Promise<number> {
  const groupKind = parseGroupKind(kind);
  const row = parseGroupInput(input);
  const { data, error } = await supabase
    .from("groups")
    .insert({ kind: groupKind, ...row, public_id: GENERATED_PUBLIC_ID })
    .select("id")
    .single();
  throwFor(error, GROUP_ERRORS);
  return data!.id;
}

/** Updates a Group or Club's name, colour and description. Rejects unknown ids or the other kind. */
export async function update(supabase: Supabase, kind: GroupKind, id: number, input: GroupInput): Promise<void> {
  const groupKind = parseGroupKind(kind);
  const groupId = idArg(id);
  const row = parseGroupInput(input);
  const { data, error } = await supabase
    .from("groups")
    .update(row)
    .eq("id", groupId)
    .eq("kind", groupKind)
    .select("id");
  throwFor(error, GROUP_ERRORS);
  if (!data?.length) throw new UserError(KIND[groupKind].invalid);
}

/** Deletes a Group or Club. Rejects unknown ids or the other kind. */
export async function remove(supabase: Supabase, kind: GroupKind, id: number): Promise<void> {
  const groupKind = parseGroupKind(kind);
  const groupId = idArg(id);
  const { data, error } = await supabase
    .from("groups")
    .delete()
    .eq("id", groupId)
    .eq("kind", groupKind)
    .select("id");
  throwFor(error, GROUP_ERRORS);
  if (!data?.length) throw new UserError(KIND[groupKind].invalid);
}

// ── Membership commands ──────────────────────────────────────

/**
 * Adds students to a Group or a Club. Resolves the Group or Club internally: joining a Group moves
 * each student out of their old one, all or nothing; a Club gains the members it didn't have.
 * Returns how many students changed and the resolved Group or Club summary.
 */
export async function join(
  supabase: Supabase,
  groupId: number,
  studentIds: readonly number[],
): Promise<MembershipChange> {
  const group = await resolveGroup(supabase, groupId);
  const ids = [...new Set(studentIds.map(idArg))];
  if (ids.length === 0) return { count: 0, group };

  if (group.kind === "group") {
    const count = await setGroupOf(supabase, ids, group.id);
    return { count, group };
  }

  const { data, error } = await supabase
    .from("group_members")
    // group_kind is filled in by a trigger from the group; it is passed only because the generated
    // types can't see that trigger and mark the column required.
    .upsert(
      ids.map((student_id) => ({ group_id: group.id, group_kind: group.kind, student_id })),
      { ignoreDuplicates: true },
    )
    .select("student_id");
  throwFor(error, UNKNOWN_STUDENT);
  return { count: data!.length, group };
}

/**
 * Removes students from a Group or a Club. Students who weren't members are skipped. Returns how
 * many students were removed, which ones (for an Undo) and the resolved Group or Club summary.
 */
export async function leave(
  supabase: Supabase,
  groupId: number,
  studentIds: readonly number[],
): Promise<MembershipChange & { studentIds: number[] }> {
  const group = await resolveGroup(supabase, groupId);
  const ids = [...new Set(studentIds.map(idArg))];
  if (ids.length === 0) return { count: 0, group, studentIds: [] };

  const removed: number[] = [];
  for (const chunk of chunkIds(ids)) {
    const { data } = check(
      await supabase
        .from("group_members")
        .delete()
        .eq("group_id", group.id)
        .in("student_id", chunk)
        .select("student_id"),
    );
    removed.push(...data.map((m) => m.student_id));
  }
  return { count: removed.length, group, studentIds: removed };
}

/** Sets the student's one Group, moving them out of their old one, or clears it (null). */
export async function setGroup(supabase: Supabase, studentId: number, groupId: number | null): Promise<number> {
  return setGroupOf(supabase, [idArg(studentId)], groupId === null ? null : idArg(groupId));
}

/** Sets the student's Clubs to exactly `clubIds`. Their Group is left alone. */
export async function setClubs(
  supabase: Supabase,
  studentId: number,
  clubIds: readonly number[],
): Promise<number> {
  const sid = idArg(studentId);
  const cids = [...new Set(clubIds.map(idArg))];
  const { data, error } = await supabase.rpc("set_student_clubs", { p_student: sid, p_clubs: cids });
  throwFor(error, { "22023": "errors.invalidClub", ...UNKNOWN_STUDENT });
  return data ? 1 : 0;
}
