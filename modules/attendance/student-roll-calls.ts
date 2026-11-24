// One student's Roll calls (docs/CONTEXT.md, "Roll call"): every Roll call they were in, newest
// first, open ones included, with their mark, note and the Block stored when they were added.
// Answers "how often was this student absent?" on the per-student page.
//
//   import { ofStudent } from "@/modules/attendance/student-roll-calls";
//   const page = await ofStudent(supabase, studentId); // null: no such student
//
// Takes the caller's Supabase client and does no role checks: RLS lets staff (and only staff) read
// Roll calls. Inactive Students keep theirs. Retired titles and marks read by their names.
import "server-only";
import { check, idArg } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { blockSnapshot, type BlockSnapshot, type Status } from "./roll-calls";

/** The student a page is about. */
export type StudentRef = { id: number; firstName: string; lastName: string; isActive: boolean };

/** One Roll call the student was in, as their row in it reads. No `mark` is unmarked. */
export type StudentRollCall = {
  rollCallId: number;
  title: string;
  status: Status;
  startedAt: string;
  mark: { id: number; name: string; color: string } | null;
  note: string | null;
  block: BlockSnapshot | null;
};

export type StudentRollCalls = { student: StudentRef; rollCalls: StudentRollCall[] };

/** The student and every Roll call they were in, newest first; null when there's no such student. */
export async function ofStudent(supabase: Supabase, studentId: number): Promise<StudentRollCalls | null> {
  const id = idArg(studentId);
  const [{ data: student }, { data: rows }] = await Promise.all([
    supabase.from("students").select("id, first_name, last_name, is_active").eq("id", id).maybeSingle().then(check),
    supabase
      .from("roll_call_students")
      .select(
        `note, block_label, block_source, block_detail, block_location_name, block_location_color,
         mark:roll_call_marks(id, name, color),
         roll_call:roll_calls!inner(id, status, started_at, title:roll_call_titles!inner(name))`,
      )
      .eq("student_id", id)
      .then(check),
  ]);
  if (!student) return null;
  const rollCalls = rows
    .map(
      (r): StudentRollCall => ({
        rollCallId: r.roll_call.id,
        title: r.roll_call.title.name,
        status: r.roll_call.status as Status,
        startedAt: r.roll_call.started_at,
        mark: r.mark,
        note: r.note,
        block: blockSnapshot(r),
      }),
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt) || b.rollCallId - a.rollCallId);
  return {
    student: { id: student.id, firstName: student.first_name, lastName: student.last_name, isActive: student.is_active },
    rollCalls,
  };
}
