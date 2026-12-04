// The Student lifecycle module (see docs/CONTEXT.md, "Student", and ADR 0003): creating, bulk
// creating, updating, activating/deactivating and removing Core Students.
//
//   import * as students from "@/lib/students";
//   const id = await students.create(supabase, { firstName: "Ada", lastName: "Lovelace" });
//
// Every function takes the caller's Supabase client and does no role checks: RLS scopes who can
// insert/delete (admins) or update (staff; Server Actions enforce admin-only on Core fields).
// Ids and inputs may come straight from forms: they are checked here.
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import { MAX_BULK_STUDENTS, nameKey, parseStudentList } from "@/lib/student-list";
import type { Supabase } from "@/lib/supabase";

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

export type ActiveStudent = { id: number; firstName: string; lastName: string };

/**
 * The active Students, to pick one from (such as the Upcoming Exceptions overview's Exception
 * dialog); with a `groupId`, only that Group's or Club's active members. By first, then last name.
 */
export async function active(supabase: Supabase, { groupId }: { groupId: number | null }): Promise<ActiveStudent[]> {
  const query =
    groupId === null
      ? supabase.from("students").select("id, first_name, last_name")
      : supabase
          .from("students")
          .select("id, first_name, last_name, group_members!inner(group_id)")
          .eq("group_members.group_id", groupId);
  const { data } = check(await query.eq("is_active", true).order("first_name").order("last_name"));
  const rows: { id: number; first_name: string; last_name: string }[] = data;
  return rows.map((s) => ({ id: s.id, firstName: s.first_name, lastName: s.last_name }));
}

// ── Commands ─────────────────────────────────────────────────

/** Creates one Student and returns its id. */
export async function create(supabase: Supabase, input: StudentNameInput): Promise<number> {
  const row = parseStudentName(input);
  const { data, error } = await supabase.from("students").insert(row).select("id").single();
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
      .insert(fresh.map(({ first_name, last_name }) => ({ first_name, last_name })));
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
