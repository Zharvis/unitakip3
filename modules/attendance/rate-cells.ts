// The Cells every staff Attendance rate is counted from (docs/CONTEXT.md, "Cell"; ADR 0010), with
// what counting them needs: the current Mark weights and the Rate band levels. The Report, a
// Student's attendance, the Student panel and staff Home all load through here, so which Cells
// count, and who may see them, is decided in one place. A Student account's own rate (My
// attendance) has its own `security definer` path (`my-attendance.ts`).
//
//   import { rateCells } from "@/modules/attendance/rate-cells";
//   const loaded = await rateCells(supabase, period, { titleId, studentIds });
//   if (!loaded) return null; // not staff
//   attendanceRates({ cells: loaded.cells, marks: loaded.marks });
//
// The staff check: RLS lets only staff read `attendance_settings`, so hidden levels mean the
// caller isn't staff, and the answer is null. The Cells are thrown away then, not just left out:
// a Roll call taker can read the `roll_call_students` rows of Roll calls they took (ADR 0008).
import "server-only";
import { idArg } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import * as lists from "./lists";
import type { WeightedMark } from "./lists";
import { chunked, readAllPages } from "./paging";
import type { DatedCell, Levels } from "./rate";
import type { RawMatrixRollCall } from "./report-model";
import { periodBounds, type Period } from "./report-period";

export type RateCells = {
  levels: Levels;
  /** Every mark with its current Mark weight, retired ones included. */
  marks: WeightedMark[];
  /** One per student in each saved Roll call, dated by its Roll call's start. */
  cells: DatedCell[];
  /** The saved Roll calls the Cells are from, oldest first. */
  rollCalls: RawMatrixRollCall[];
};

/**
 * The Cells of every saved Roll call started on the facility-local days of `period`, optionally
 * under `titleId`, for `studentIds` (every student when left out), with the current Mark weights
 * and Rate band levels. Open Roll calls never count. Null for anyone but staff.
 */
export async function rateCells(
  supabase: Supabase,
  period: Period,
  { titleId = null, studentIds }: { titleId?: number | null; studentIds?: readonly number[] } = {},
): Promise<RateCells | null> {
  const [levels, marks, saved] = await Promise.all([
    lists.rateLevels(supabase),
    lists.weightedMarks(supabase),
    savedCells(supabase, period, titleId, studentIds),
  ]);
  if (!levels) return null;
  return { levels, marks, ...saved };
}

async function savedCells(
  supabase: Supabase,
  period: Period,
  titleId: number | null,
  studentIds: readonly number[] | undefined,
): Promise<Pick<RateCells, "cells" | "rollCalls">> {
  const { from, until } = periodBounds(period);
  const chunks = studentIds ? chunked(studentIds) : [null];

  const pages = await Promise.all(
    chunks.map((ids) =>
      readAllPages<{
        student_id: number;
        mark_id: number | null;
        roll_call: { id: number; public_id: string; started_at: string; title: { name: string } | null };
      }>((start, end) => {
        let q = supabase
          .from("roll_call_students")
          .select("student_id, mark_id, roll_call:roll_calls!inner(id, public_id, started_at, title:roll_call_titles(name))")
          .eq("roll_call.status", "saved")
          .gte("roll_call.started_at", from.toISOString())
          .lt("roll_call.started_at", until.toISOString())
          .order("id", { ascending: true })
          .range(start, end);
        if (ids) q = q.in("student_id", ids);
        if (titleId !== null) q = q.eq("roll_call.title_id", idArg(titleId));
        return q;
      }),
    ),
  );

  const rollCalls = new Map<number, RawMatrixRollCall>();
  const cells: DatedCell[] = [];
  for (const row of pages.flat()) {
    const rc = row.roll_call;
    if (!rollCalls.has(rc.id)) rollCalls.set(rc.id, { id: rc.id, publicId: rc.public_id, startedAt: rc.started_at, title: rc.title?.name ?? null });
    cells.push({ studentId: row.student_id, rollCallId: rc.id, markId: row.mark_id, startedAt: rc.started_at });
  }
  return {
    rollCalls: [...rollCalls.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id),
    cells,
  };
}
