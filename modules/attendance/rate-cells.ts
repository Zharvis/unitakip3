// The Cells every staff Attendance rate is counted from (docs/CONTEXT.md, "Cell"; ADR 0010), with
// what counting them needs: the current Mark weights and the Rate band levels. The Report, a
// Student's attendance, the Student panel and staff Home all load through here, so which Cells
// count, and who may see them, is decided in one place. Staff Home needs only whole days, so it
// gets the same Cells counted per Roll call and mark (`rateMarkCounts`). A Student account's own
// rate (My attendance) has its own `security definer` path (`my-attendance.ts`).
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
import { chunked, readAllById, readAllPages } from "./paging";
import type { DatedCell, DatedMarkCount, Levels, RateCell, RateMark } from "./rate";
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

/** Staff Home's read (`homeRates`): the period's Cells counted per Roll call and mark, not one by one. */
export type RateMarkCounts = {
  levels: Levels;
  /** Every mark's current Mark weight, retired ones included. */
  marks: RateMark[];
  /** Per saved Roll call and mark (null for unmarked): how many of its Cells have it. */
  counts: DatedMarkCount[];
};

/**
 * The Cells of every saved Roll call started on the facility-local days of `period`, counted per
 * Roll call and mark by the database (`saved_mark_counts`), with the current Mark weights and Rate
 * band levels: for rates of whole days and periods (`dailyRates`, `periodRate`), which count them
 * exactly as they count the Cells `rateCells` reads. Open Roll calls never count. Null for anyone
 * but staff, and the database hands anyone else no counts to begin with.
 */
export async function rateMarkCounts(supabase: Supabase, period: Period): Promise<RateMarkCounts | null> {
  const { from, until } = periodBounds(period);
  const [levels, marks, rows] = await Promise.all([
    lists.rateLevels(supabase),
    lists.markWeights(supabase),
    // Ordered by Roll call and mark, so pages follow each other.
    readAllPages((start, end) => supabase.rpc("saved_mark_counts", { p_from: from.toISOString(), p_until: until.toISOString() }).range(start, end)),
  ]);
  if (!levels) return null;
  return { levels, marks, counts: rows.map((r) => ({ startedAt: r.started_at, markId: r.mark_id, cells: r.cells })) };
}

/**
 * The saved Roll calls once, and their Cells without them: the Roll call is a filter on the Cells
 * (an embed without columns), not a copy in every row, and both are read by keyset on `id`.
 */
async function savedCells(
  supabase: Supabase,
  period: Period,
  titleId: number | null,
  studentIds: readonly number[] | undefined,
): Promise<Pick<RateCells, "cells" | "rollCalls">> {
  const { from, until } = periodBounds(period);
  const chunks = studentIds ? chunked(studentIds) : [null];

  const [saved, pages] = await Promise.all([
    readAllById((afterId, limit) => {
      let q = supabase
        .from("roll_calls")
        .select("id, public_id, started_at, title:roll_call_titles(name)")
        .eq("status", "saved")
        .gte("started_at", from.toISOString())
        .lt("started_at", until.toISOString())
        .order("id", { ascending: true })
        .limit(limit);
      if (titleId !== null) q = q.eq("title_id", idArg(titleId));
      return afterId === null ? q : q.gt("id", afterId);
    }),
    Promise.all(
      chunks.map((ids) =>
        readAllById((afterId, limit) => {
          let q = supabase
            .from("roll_call_students")
            .select("id, roll_call_id, student_id, mark_id, roll_call:roll_calls!inner()")
            .eq("roll_call.status", "saved")
            .gte("roll_call.started_at", from.toISOString())
            .lt("roll_call.started_at", until.toISOString())
            .order("id", { ascending: true })
            .limit(limit);
          if (ids) q = q.in("student_id", ids);
          if (titleId !== null) q = q.eq("roll_call.title_id", idArg(titleId));
          return afterId === null ? q : q.gt("id", afterId);
        }),
      ),
    ),
  ]);
  return joinCells(
    saved.map((rc) => ({ id: rc.id, publicId: rc.public_id, startedAt: rc.started_at, title: rc.title?.name ?? null })),
    pages.flat().map((row) => ({ studentId: row.student_id, rollCallId: row.roll_call_id, markId: row.mark_id })),
  );
}

/**
 * Dates each Cell by its Roll call's start and keeps the Roll calls that have Cells, oldest first.
 * The two are read side by side: a Cell of a Roll call saved between the reads has no Roll call
 * here and is left out, as if read a moment earlier.
 */
export function joinCells(saved: readonly RawMatrixRollCall[], cells: readonly RateCell[]): Pick<RateCells, "cells" | "rollCalls"> {
  const byId = new Map(saved.map((rc) => [rc.id, rc]));
  const withCells = new Map<number, RawMatrixRollCall>();
  const dated: DatedCell[] = [];
  for (const cell of cells) {
    const rc = byId.get(cell.rollCallId);
    if (!rc) continue;
    withCells.set(rc.id, rc);
    dated.push({ ...cell, startedAt: rc.startedAt });
  }
  return {
    rollCalls: [...withCells.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id),
    cells: dated,
  };
}
