// Roll calls (docs/CONTEXT.md, "Roll call"): starting one for a set of students, marking them per
// tap, adding and removing students, saving, and reading them back.
//
//   import * as rollCalls from "@/modules/attendance/roll-calls";
//   const studentIds = await rollCalls.scopeStudents(supabase, { kind: "group", id });
//   const id = await rollCalls.start(supabase, { titleId, scope: { kind: "group", id }, studentIds });
//   await rollCalls.setMark(supabase, id, studentId, markId); // null clears it to unmarked
//   await rollCalls.save(supabase, id);
//
// Every function takes the caller's Supabase client and does no role checks: RLS lets staff (and
// only staff) read and write Roll calls. The database sets who started, marked and saved, and
// keeps History (see the attendance_roll_calls migration). A student row is addressed by its Roll
// call and student. Ids may come straight from a client: they are checked here.
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { NOTE_MAX } from "./marking";
import { OVERVIEW_PAGE_SIZE, startedWithin, type OverviewFilter } from "./overview-filter";

/**
 * How the students of a Roll call were chosen: every active Student, the active Members of one
 * Group or Club, or a hand-picked selection. The chosen list is adjustable before the start.
 */
export type Scope = { kind: "everyone" } | { kind: "group" | "club"; id: number } | { kind: "selection" };

export type ScopeKind = "everyone" | "group" | "club" | "location" | "selection";

export type Status = "open" | "saved";

/** One student in a Roll call. No mark (`markId` null) is unmarked. */
export type RollCallStudent = {
  studentId: number;
  firstName: string;
  lastName: string;
  isActive: boolean;
  markId: number | null;
  note: string | null;
  /** Who last changed the mark or note, and when; null while untouched. */
  markedBy: string | null;
  markedById: string | null;
  markedAt: string | null;
};

export type RollCall = {
  id: number;
  title: string;
  status: Status;
  /** How the students were chosen; `label` is the Group's or Club's name at the start. */
  scope: { kind: ScopeKind; label: string | null };
  startedAt: string;
  startedBy: string | null;
  savedAt: string | null;
  /** In no particular order: screens sort them by name. */
  students: RollCallStudent[];
};

/** A Roll call as the overview lists it. `counts` maps a mark id to how many students have it. */
export type Summary = {
  id: number;
  titleId: number;
  title: string;
  status: Status;
  startedAt: string;
  startedBy: string | null;
  savedAt: string | null;
  total: number;
  unmarked: number;
  counts: Record<number, number>;
};

// ── Choosing students ─────────────────────────────────────────

/** The students a scope chooses: active ones only. A selection chooses none (staff pick them). */
export async function scopeStudents(supabase: Supabase, scope: Scope): Promise<number[]> {
  switch (scope.kind) {
    case "selection":
      return [];
    case "everyone": {
      const { data } = check(await supabase.from("students").select("id").eq("is_active", true));
      return data.map((s) => s.id);
    }
    case "group":
    case "club": {
      await scopeLabel(supabase, scope);
      const { data } = check(
        await supabase.from("group_members").select("student_id, students!inner(is_active)").eq("group_id", idArg(scope.id)).eq("students.is_active", true),
      );
      return data.map((m) => m.student_id);
    }
  }
}

/** A student a checklist offers. */
export type Candidate = { id: number; firstName: string; lastName: string };

/** Every active Student, the ones a Roll call can hold, in no particular order. */
export async function activeStudents(supabase: Supabase): Promise<Candidate[]> {
  const { data } = check(await supabase.from("students").select("id, first_name, last_name").eq("is_active", true));
  return data.map((s) => ({ id: s.id, firstName: s.first_name, lastName: s.last_name }));
}

/** The name a scope is recorded under: its Group's or Club's (which must be of that kind). */
async function scopeLabel(supabase: Supabase, scope: Scope): Promise<string | null> {
  if (scope.kind !== "group" && scope.kind !== "club") return null;
  const { data } = check(await supabase.from("groups").select("name").eq("id", idArg(scope.id)).eq("kind", scope.kind).maybeSingle());
  if (!data) throw new UserError("errors.invalidSelection");
  return data.name;
}

/**
 * The rows `studentIds` get in a Roll call, at the start or when added later. This is where a
 * row's values beyond the student are taken when the student is added.
 */
function studentRows(studentIds: readonly number[]): { student_id: number }[] {
  return studentIds.map((student_id) => ({ student_id }));
}

// ── Commands ──────────────────────────────────────────────────

/**
 * Starts a Roll call under an active title for `studentIds` (as chosen by `scope`, then adjusted),
 * and returns its id. Inactive Students are left out and repeated ids count once; with none left
 * it isn't started. The Roll call and its rows are created in one transaction.
 */
export async function start(
  supabase: Supabase,
  { titleId, scope, studentIds }: { titleId: number; scope: Scope; studentIds: readonly unknown[] },
): Promise<number> {
  const ids = [...new Set(studentIds.map(idArg))];
  if (ids.length === 0) throw new UserError("errors.pickStudents");
  const label = await scopeLabel(supabase, scope);
  const { data, error } = await supabase.rpc("start_roll_call", {
    p_title_id: idArg(titleId),
    p_scope_kind: scope.kind,
    p_scope_label: label ?? "",
    p_students: studentRows(ids),
  });
  throwFor(error, { "22023": "errors.invalidSelection", P0002: "errors.pickStudents", "23503": "errors.invalidSelection" });
  return data!;
}

/** Updates one student's row; a student who isn't in the Roll call is an invalid selection. */
async function updateRow(supabase: Supabase, rollCallId: number, studentId: number, patch: { mark_id?: number | null; note?: string | null }) {
  const { data, error } = await supabase
    .from("roll_call_students")
    .update(patch)
    .eq("roll_call_id", idArg(rollCallId))
    .eq("student_id", idArg(studentId))
    .select("id");
  throwFor(error, { "22023": "errors.invalidSelection", "23503": "errors.invalidSelection" });
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Gives a student a mark (an active one), or clears it to unmarked with null. The last write wins. */
export async function setMark(supabase: Supabase, rollCallId: number, studentId: number, markId: number | null): Promise<void> {
  await updateRow(supabase, rollCallId, studentId, { mark_id: markId === null ? null : idArg(markId) });
}

/** Sets a student's note, trimmed; an empty one clears it. */
export async function setNote(supabase: Supabase, rollCallId: number, studentId: number, note: string): Promise<void> {
  const trimmed = String(note).trim();
  if (trimmed.length > NOTE_MAX) throw new UserError("attendance.errors.noteTooLong", { max: NOTE_MAX });
  await updateRow(supabase, rollCallId, studentId, { note: trimmed || null });
}

/** Adds active students to a Roll call, unmarked; those already in it stay as they are. */
export async function addStudents(supabase: Supabase, rollCallId: number, studentIds: readonly unknown[]): Promise<void> {
  const id = idArg(rollCallId);
  const ids = [...new Set(studentIds.map(idArg))];
  if (ids.length === 0) throw new UserError("errors.pickStudents");
  const { error } = await supabase
    .from("roll_call_students")
    .upsert(studentRows(ids).map((row) => ({ ...row, roll_call_id: id })), { onConflict: "roll_call_id,student_id", ignoreDuplicates: true });
  throwFor(error, { "22023": "attendance.errors.inactiveStudent", "23503": "errors.invalidSelection" });
}

/** Takes a student out of a Roll call, their mark and note with them. */
export async function removeStudent(supabase: Supabase, rollCallId: number, studentId: number): Promise<void> {
  const { data } = check(
    await supabase.from("roll_call_students").delete().eq("roll_call_id", idArg(rollCallId)).eq("student_id", idArg(studentId)).select("id"),
  );
  if (!data.length) throw new UserError("errors.invalidSelection");
}

/** Saves an open Roll call, whatever is still unmarked. */
export async function save(supabase: Supabase, rollCallId: number): Promise<void> {
  const { data } = check(
    await supabase.from("roll_calls").update({ status: "saved" }).eq("id", idArg(rollCallId)).eq("status", "open").select("id"),
  );
  if (!data.length) throw new UserError("errors.invalidSelection");
}

// ── Reads ─────────────────────────────────────────────────────

/** One Roll call with its students; null when there is none the caller may read. */
export async function read(supabase: Supabase, rollCallId: number): Promise<RollCall | null> {
  const { data } = check(
    await supabase
      .from("roll_calls")
      .select(
        `id, status, scope_kind, scope_label, started_at, saved_at,
         title:roll_call_titles!inner(name),
         starter:profiles!roll_calls_started_by_fkey(full_name),
         roll_call_students(student_id, mark_id, note, marked_by, marked_at,
           student:students!inner(first_name, last_name, is_active),
           marker:profiles!roll_call_students_marked_by_fkey(full_name))`,
      )
      .eq("id", idArg(rollCallId))
      .maybeSingle(),
  );
  if (!data) return null;
  return {
    id: data.id,
    title: data.title.name,
    status: data.status as Status,
    scope: { kind: data.scope_kind as ScopeKind, label: data.scope_label },
    startedAt: data.started_at,
    startedBy: data.starter?.full_name ?? null,
    savedAt: data.saved_at,
    students: data.roll_call_students.map((s) => ({
      studentId: s.student_id,
      firstName: s.student.first_name,
      lastName: s.student.last_name,
      isActive: s.student.is_active,
      markId: s.mark_id,
      note: s.note,
      markedBy: s.marker?.full_name ?? null,
      markedById: s.marked_by,
      markedAt: s.marked_at,
    })),
  };
}

/** One page of the overview, and whether there's a page after it. */
export type OverviewPage = { rollCalls: Summary[]; hasNext: boolean };

/**
 * The Roll calls a filter matches (see overview-filter.ts), a page of OVERVIEW_PAGE_SIZE at a
 * time: open ones first, then newest first, with their counts. Any title can be filtered on,
 * retired ones too; the date range is on the start, in facility-time days.
 */
export async function overview(
  supabase: Supabase,
  { titleId = null, from = null, to = null, page = 1 }: Partial<OverviewFilter> = {},
): Promise<OverviewPage> {
  const offset = (Math.max(1, Math.trunc(page)) - 1) * OVERVIEW_PAGE_SIZE;
  let query = supabase
    .from("roll_call_summaries")
    .select("id, title_id, title, status, started_at, started_by_name, saved_at, total, unmarked, counts")
    .order("status", { ascending: true })
    .order("started_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + OVERVIEW_PAGE_SIZE); // one extra row tells whether there's a next page
  if (titleId !== null) query = query.eq("title_id", idArg(titleId));
  const range = startedWithin(from, to);
  if (range.from) query = query.gte("started_at", range.from);
  if (range.before) query = query.lt("started_at", range.before);
  const { data } = check(await query);
  return { rollCalls: data.slice(0, OVERVIEW_PAGE_SIZE).map(summary), hasNext: data.length > OVERVIEW_PAGE_SIZE };
}

type SummaryRow = {
  id: number | null;
  title_id: number | null;
  title: string | null;
  status: string | null;
  started_at: string | null;
  started_by_name: string | null;
  saved_at: string | null;
  total: number | null;
  unmarked: number | null;
  counts: unknown;
};

/** A row of roll_call_summaries (a view, so every column reads as nullable). */
export function summary(row: SummaryRow): Summary {
  const counts = (row.counts ?? {}) as Record<string, number>;
  return {
    id: row.id!,
    titleId: row.title_id!,
    title: row.title!,
    status: row.status as Status,
    startedAt: row.started_at!,
    startedBy: row.started_by_name,
    savedAt: row.saved_at,
    total: row.total ?? 0,
    unmarked: row.unmarked ?? 0,
    counts: Object.fromEntries(Object.entries(counts).map(([mark, n]) => [Number(mark), n])),
  };
}
