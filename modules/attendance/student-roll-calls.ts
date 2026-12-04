// One student's Roll calls (docs/CONTEXT.md, "Roll call"): every Roll call they were in, newest
// first, open ones included, with their mark, note and the Block stored when they were added,
// optionally only those started in a period (the Report's, facility-local days) and under a title.
// Answers "how often was this student absent?" on the per-student page.
//
//   import { ofStudent } from "@/modules/attendance/student-roll-calls";
//   const page = await ofStudent(supabase, studentId, { period, titleId }); // null: no such student
//
// Takes the caller's Supabase client and does no role checks: it is for staff (its page requires
// them). RLS shows nobody else another student, and Blocks reach staff only. Inactive Students
// keep theirs. Retired titles and marks read by their names.
import "server-only";
import { check, idArg } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import type { MarkKey } from "./lists";
import { periodBounds, type Period } from "./report-period";
import { blockKey, blocks, parseStatus, type BlockSnapshot, type Status } from "./roll-calls";

/** The student a page is about. */
export type StudentRef = { id: number; firstName: string; lastName: string; isActive: boolean };

/** One Roll call the student was in, as their row in it reads. No `mark` is unmarked. */
export type StudentRollCall = {
  rollCallId: number;
  title: string | null;
  status: Status;
  startedAt: string;
  mark: { id: number; key: MarkKey | null; name: string; code: string; color: string } | null;
  note: string | null;
  block: BlockSnapshot | null;
};

export type StudentRollCalls = { student: StudentRef; rollCalls: StudentRollCall[] };

export type Filters = {
  /** Only Roll calls started in this period. */
  period?: Period | null;
  /** Only Roll calls under this title. */
  titleId?: number | null;
};

/**
 * The student and every Roll call they were in (started in the period and under the title, when
 * given), newest first; null when there's no such student.
 */
export async function ofStudent(
  supabase: Supabase,
  studentId: number,
  { period = null, titleId = null }: Filters = {},
): Promise<StudentRollCalls | null> {
  const id = idArg(studentId);
  let query = supabase
    .from("roll_call_students")
    .select(
      `note,
       mark:roll_call_marks(id, key, name, code, color),
       roll_call:roll_calls!inner(id, status, started_at, title:roll_call_titles(name))`,
    )
    .eq("student_id", id);
  if (period) {
    const { from, until } = periodBounds(period);
    query = query.gte("roll_call.started_at", from.toISOString()).lt("roll_call.started_at", until.toISOString());
  }
  if (titleId !== null) query = query.eq("roll_call.title_id", idArg(titleId));
  const [{ data: student }, { data: rows }, blocksByRow] = await Promise.all([
    supabase.from("students").select("id, first_name, last_name, is_active").eq("id", id).maybeSingle().then(check),
    query.then(check),
    blocks(supabase, { studentId: id }),
  ]);
  if (!student) return null;
  const rollCalls = rows
    .map(
      (r): StudentRollCall => ({
        rollCallId: r.roll_call.id,
        title: r.roll_call.title?.name ?? null,
        status: parseStatus(r.roll_call.status),
        startedAt: r.roll_call.started_at,
        mark: r.mark && { ...r.mark, key: r.mark.key as MarkKey | null },
        note: r.note,
        block: blocksByRow.get(blockKey(r.roll_call.id, id)) ?? null,
      }),
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt) || b.rollCallId - a.rollCallId);
  return {
    student: { id: student.id, firstName: student.first_name, lastName: student.last_name, isActive: student.is_active },
    rollCalls,
  };
}

/**
 * How often the student got each mark (mark id → count) in the saved Roll calls of `rollCalls`,
 * as the Report counts them: open Roll calls and unmarked rows are left out. Feed it to `rate()`.
 */
export function savedCounts(rollCalls: readonly Pick<StudentRollCall, "status" | "mark">[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const rc of rollCalls) {
    if (rc.status === "saved" && rc.mark) counts[rc.mark.id] = (counts[rc.mark.id] ?? 0) + 1;
  }
  return counts;
}
