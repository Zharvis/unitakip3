// The Student lifecycle module (see docs/CONTEXT.md, "Student", and ADR 0003): creating, bulk
// creating, updating, activating/deactivating and removing Core Students; and the Roster's reads of
// them (ADR 0011): the Students list with its Needs attention, and the Roster's Home summary.
//
//   import * as students from "@/lib/students";
//   const id = await students.create(supabase, { firstName: "Ada", lastName: "Lovelace" });
//
// Every function takes the caller's Supabase client and does no role checks: RLS scopes who can
// insert/delete (admins) or update (staff; Server Actions enforce admin-only on Core fields).
// Ids and inputs may come straight from forms: they are checked here.
import "server-only";
import { UserError, check, idArg, parsePublicId, throwFor } from "@/lib/action";
import type { GroupKind } from "@/lib/group-kind";
import type { Membership } from "@/lib/groups";
import { groupSections, type GroupSection } from "@/lib/group-sections";
import { ROSTER_FLAGS, type RosterFlag } from "@/lib/roster";
import { MAX_BULK_STUDENTS, nameKey, parseStudentList } from "@/lib/student-list";
import { GENERATED_PUBLIC_ID, type Supabase } from "@/lib/supabase";

const STUDENT_ERRORS = {
  "23514": "errors.nameRequired",
} as const;

const PAGE_SIZE = 1000;
const ID_CHUNK_SIZE = 200;

export type StudentNameInput = {
  firstName: string;
  lastName: string;
};

export type StudentUpdateInput = StudentNameInput & {
  notes?: string | null;
  isActive: boolean;
};

export type CreateManyResult = {
  added: number;
  skipped: number;
};

function parseStudentName(input: StudentNameInput): { first_name: string; last_name: string } {
  const first_name = input.firstName.trim();
  const last_name = input.lastName.trim();
  if (!first_name || !last_name) throw new UserError("errors.nameRequired");
  return { first_name, last_name };
}

function chunkIds(ids: readonly number[], size = ID_CHUNK_SIZE): number[][] {
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size));
  return chunks;
}

async function fetchExistingStudentNames(supabase: Supabase): Promise<{ first_name: string; last_name: string }[]> {
  const all: { first_name: string; last_name: string }[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data } = check(
      await supabase
        .from("students")
        .select("first_name, last_name")
        .order("id", { ascending: true })
        .range(from, from + PAGE_SIZE - 1),
    );
    all.push(...data);
    if (data.length < PAGE_SIZE) return all;
  }
}

// ── Queries ──────────────────────────────────────────────────

export type ActiveStudent = { id: number; publicId: string; firstName: string; lastName: string };

/**
 * The active Students, to pick one from (such as the Upcoming Exceptions overview's Exception
 * dialog); with a `groupId`, only that Group's or Club's active members. By first, then last name.
 */
export async function active(supabase: Supabase, { groupId }: { groupId: number | null }): Promise<ActiveStudent[]> {
  const query =
    groupId === null
      ? supabase.from("students").select("id, public_id, first_name, last_name")
      : supabase
          .from("students")
          .select("id, public_id, first_name, last_name, group_members!inner(group_id)")
          .eq("group_members.group_id", groupId);
  const { data } = check(await query.eq("is_active", true).order("first_name").order("last_name"));
  const rows: { id: number; public_id: string; first_name: string; last_name: string }[] = data;
  return rows.map((s) => ({ id: s.id, publicId: s.public_id, firstName: s.first_name, lastName: s.last_name }));
}

/** An active Student with their current Group and Club memberships, as the board reads them. */
export type ActiveStudentWithMemberships = ActiveStudent & { outsidePaused: boolean; memberships: Membership[] };

/**
 * Every active Student with their current memberships (not dated: a Group filter on the board
 * uses today's members at any shown instant) and whether the Outside is paused for them.
 */
export async function activeWithMemberships(supabase: Supabase): Promise<ActiveStudentWithMemberships[]> {
  const { data } = check(
    await supabase
      .from("students")
      .select("id, public_id, first_name, last_name, outside_paused, group_members(group_id, group_kind)")
      .eq("is_active", true),
  );
  return data.map((s) => ({
    id: s.id,
    publicId: s.public_id,
    firstName: s.first_name,
    lastName: s.last_name,
    outsidePaused: s.outside_paused,
    memberships: s.group_members,
  }));
}

export type StudentByPublicId = {
  id: number;
  publicId: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  /** Their Group and Clubs. */
  memberships: Membership[];
};

/**
 * Resolves a Student by its URL `public_id`; returns null for malformed IDs, missing rows, or
 * rows hidden by RLS.
 */
export async function byPublicId(supabase: Supabase, publicId: string): Promise<StudentByPublicId | null> {
  const parsed = parsePublicId(publicId);
  if (parsed === null) return null;
  const { data } = check(
    await supabase
      .from("students")
      .select("id, public_id, first_name, last_name, is_active, group_members(group_id, group_kind)")
      .eq("public_id", parsed)
      .maybeSingle(),
  );
  if (!data) return null;
  return {
    id: data.id,
    publicId: data.public_id,
    firstName: data.first_name,
    lastName: data.last_name,
    isActive: data.is_active,
    memberships: data.group_members,
  };
}

export type RosterGroup = { id: number; publicId: string; name: string; color: string | null; kind: GroupKind };

/** One Student on the Roster's Students list. */
export type RosterStudent = {
  id: number;
  publicId: string;
  /** As the caller's `name` spells it. */
  name: string;
  isActive: boolean;
  /** Their Group (at most one) and Clubs. */
  groups: RosterGroup[];
};

export type RosterList = {
  /** How many Students the caller sees, before any filter. */
  total: number;
  /** How many Students in the Group filter have each Needs attention flag (inactive ones have none). */
  counts: Record<RosterFlag, number>;
  /**
   * The listed Students (the Group filter's, then the Needs attention filter's), by their Group:
   * Groups A–Z, then no Group (Clubs don't count); active Students first, each A–Z.
   */
  sections: GroupSection<RosterStudent, RosterGroup>[];
  /** Every Student's name as `nameKey` spells it, for Bulk add to tell which names already exist. */
  existingNames: string[];
};

/** A Student's Needs attention flags on the Roster: none while inactive. */
function rosterFlags(groups: readonly RosterGroup[], hasAccount: boolean, isActive: boolean): RosterFlag[] {
  if (!isActive) return [];
  const flags: RosterFlag[] = [];
  if (!groups.some((g) => g.kind === "group")) flags.push("noGroup");
  if (!hasAccount) flags.push("noAccount");
  return flags;
}

/**
 * The Roster's Students list as the caller's RLS shows it. `groupId` narrows it to one Group's or
 * Club's members, before the Needs attention counts, so they follow it; `attention` then to the
 * Students with that flag. Names come from `name` and sort by `compare`.
 */
export async function list(
  supabase: Supabase,
  {
    groupId,
    attention,
    name,
    compare,
  }: {
    groupId: number | null;
    attention: RosterFlag | null;
    name: (first: string, last: string) => string;
    compare: (a: string, b: string) => number;
  },
): Promise<RosterList> {
  const { data } = check(
    await supabase
      .from("students")
      .select("id, public_id, first_name, last_name, is_active, group_members(groups(id, public_id, name, color, kind)), account:profiles(id)"),
  );
  const inGroup = data
    .map((s) => {
      const groups: RosterGroup[] = s.group_members.flatMap((m) =>
        m.groups
          ? [
              {
                id: m.groups.id,
                publicId: m.groups.public_id,
                name: m.groups.name,
                color: m.groups.color,
                kind: m.groups.kind,
              },
            ]
          : [],
      );
      const student: RosterStudent = {
        id: s.id,
        publicId: s.public_id,
        name: name(s.first_name, s.last_name),
        isActive: s.is_active,
        groups,
      };
      return { student, flags: rosterFlags(groups, s.account !== null, s.is_active) };
    })
    .filter(({ student }) => groupId === null || student.groups.some((g) => g.id === groupId));

  const counts = Object.fromEntries(ROSTER_FLAGS.map((flag) => [flag, 0])) as Record<RosterFlag, number>;
  for (const { flags } of inGroup) for (const flag of flags) counts[flag]++;

  const listed = inGroup.filter(({ flags }) => attention === null || flags.includes(attention)).map((r) => r.student);
  const sectionGroups = new Map<number, RosterGroup>();
  const tagged = listed.map((student) => {
    const group = student.groups.find((g) => g.kind === "group") ?? null;
    if (group) sectionGroups.set(group.id, group);
    return { student, name: student.name, groupId: group?.id ?? null };
  });
  const sections = groupSections(tagged, [...sectionGroups.values()], compare).map(({ group, students: rows }) => ({
    group,
    students: rows.map((r) => r.student).toSorted((a, b) => Number(b.isActive) - Number(a.isActive)),
  }));

  return {
    total: data.length,
    counts,
    sections,
    existingNames: data.map((s) => nameKey(s.first_name, s.last_name)),
  };
}

// ── Commands ─────────────────────────────────────────────────

/** Creates one Student and returns its id. */
export async function create(supabase: Supabase, input: StudentNameInput): Promise<number> {
  const row = parseStudentName(input);
  const { data, error } = await supabase
    .from("students")
    .insert({ ...row, public_id: GENERATED_PUBLIC_ID })
    .select("id")
    .single();
  throwFor(error, STUDENT_ERRORS);
  return data!.id;
}

/**
 * Creates many Students from a pasted list (see lib/student-list.ts). Names already present are
 * skipped; fresh Students are inserted in one statement so the list succeeds completely or not at all.
 */
export async function createMany(supabase: Supabase, rawList: string): Promise<CreateManyResult> {
  const { students, invalid, repeated } = parseStudentList(rawList);
  if (invalid.length) throw new UserError("errors.unreadableLines", { lines: invalid.join(", ") });
  if (students.length === 0) throw new UserError("errors.noStudentsInList");
  if (students.length > MAX_BULK_STUDENTS) throw new UserError("errors.tooManyStudents", { max: MAX_BULK_STUDENTS });

  const existing = await fetchExistingStudentNames(supabase);
  const have = new Set(existing.map((s) => nameKey(s.first_name, s.last_name)));
  const fresh = students.filter((s) => !have.has(nameKey(s.first_name, s.last_name)));

  if (fresh.length) {
    const { error } = await supabase
      .from("students")
      .insert(
        fresh.map(({ first_name, last_name }) => ({
          first_name,
          last_name,
          public_id: GENERATED_PUBLIC_ID,
        })),
      );
    throwFor(error, STUDENT_ERRORS);
  }

  return {
    added: fresh.length,
    skipped: students.length - fresh.length + repeated.length,
  };
}

/** Updates a Student's Core fields (name, staff notes and active state). */
export async function update(supabase: Supabase, studentId: number, input: StudentUpdateInput): Promise<void> {
  const id = idArg(studentId);
  const { first_name, last_name } = parseStudentName(input);
  const notes = input.notes?.trim() || null;
  const { data, error } = await supabase
    .from("students")
    .update({ first_name, last_name, notes, is_active: input.isActive })
    .eq("id", id)
    .select("id");
  throwFor(error, STUDENT_ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Deletes a Student. Module data pointing at it cascades or snapshots per ADR 0003. */
export async function remove(supabase: Supabase, studentId: number): Promise<void> {
  const { data, error } = await supabase.from("students").delete().eq("id", idArg(studentId)).select("id");
  throwFor(error, STUDENT_ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Sets `is_active` for the given Students and returns how many rows were updated. */
export async function setActive(
  supabase: Supabase,
  studentIds: readonly unknown[],
  active: boolean,
): Promise<number> {
  const ids = [...new Set(studentIds.map(idArg))];
  if (ids.length === 0) throw new UserError("errors.pickStudents");

  let changed = 0;
  for (const chunk of chunkIds(ids)) {
    const { data } = check(
      await supabase.from("students").update({ is_active: active }).in("id", chunk).select("id"),
    );
    changed += data.length;
  }
  return changed;
}
