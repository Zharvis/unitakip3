// One student's Roll calls (docs/CONTEXT.md, "Roll call"): every Roll call they were in, newest
// first, open ones included, with their mark, note and the Block stored when they were added.
// Answers "how often was this student absent?" on the per-student page.
//
//   import { ofStudent } from "@/modules/attendance/student-roll-calls";
//   const page = await ofStudent(supabase, studentId); // null: no such student
//
// Takes the caller's Supabase client and does no role checks: it is for staff (its page requires
// them). RLS shows nobody else another student, and Blocks reach staff only. Inactive Students
// keep theirs. Retired titles and marks read by their names.
import "server-only";
import { check, idArg } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import type { MarkKey } from "./lists";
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

/** The student and every Roll call they were in, newest first; null when there's no such student. */
export async function ofStudent(supabase: Supabase, studentId: number): Promise<StudentRollCalls | null> {
  const id = idArg(studentId);
  const [{ data: student }, { data: rows }, blocksByRow] = await Promise.all([
    supabase.from("students").select("id, first_name, last_name, is_active").eq("id", id).maybeSingle().then(check),
    supabase
      .from("roll_call_students")
      .select(
        `note,
         mark:roll_call_marks(id, key, name, code, color),
         roll_call:roll_calls!inner(id, status, started_at, title:roll_call_titles(name))`,
      )
      .eq("student_id", id)
      .then(check),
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
