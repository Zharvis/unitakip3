// A Student account's own attendance (docs/CONTEXT.md, "My attendance"; ADR 0012): the one read
// behind the My attendance page and the 4-week calendar on student Home, so both always agree.
//
//   import { myAttendance, myRollCalls } from "@/modules/attendance/my-attendance";
//   const mine = await myAttendance(supabase); // { window, windowSource, levels, rate, rollCalls }
//   const recent = await myRollCalls(supabase, { from: "2026-11-16" }); // Home's calendar
//
// Both RPCs are `security definer` and resolve the caller through current_student_id()
// (20270118000000_attendance_my_attendance.sql): staff, pending users, unlinked accounts and
// inactive Students get an empty list and no rate. Mark weights never leave the database for
// non-staff callers, so SQL sums the counted marks' weights and the shared `rateOf` (rate.ts)
// divides, as for the staff Report: both rates agree for the same period.
import "server-only";
import { check } from "@/lib/action";
import { currentForDay } from "@/lib/cycles-server";
import type { Supabase } from "@/lib/supabase";
import { localDayKey, localToDate, nextDayKey } from "@/lib/time";
import { mondayAlignedFourWeeks } from "./four-weeks";
import type { MarkKey } from "./lists";
import type { MyAttendanceWindowSource } from "./my-attendance-window";
import { rateOf, type Levels, type Rate } from "./rate";
import type { Period } from "./report-period";

export type { MyAttendanceWindowSource };

/** One saved Roll call in which the student was given a mark, with its current mark. */
export type MyRollCall = {
  rollCallId: number;
  title: string;
  startedAt: string;
  mark: { id: number; key: MarkKey | null; name: string; code: string; color: string };
};

export type MyAttendance = {
  /** The active Cycle or Monday-aligned 4-week fallback (facility days, inclusive) the rate covers. */
  window: Period;
  /** Whether `window` comes from an active Cycle or the Monday-aligned 4-week fallback. */
  windowSource: MyAttendanceWindowSource;
  /** Rate band levels, or null when the caller isn't an active, linked Student account. */
  levels: Levels | null;
  /** Attendance rate over `window` (unrounded), or null when nothing in it counts. */
  rate: Rate | null;
  /** Every marked saved Roll call, newest first (not limited to `window`). */
  rollCalls: MyRollCall[];
};

/** The signed-in Student account's own attendance; empty for anyone else. */
export async function myAttendance(supabase: Supabase, { now = new Date() }: { now?: Date } = {}): Promise<MyAttendance> {
  const activeCycle = await currentForDay(supabase, localDayKey(now));
  const window: Period = activeCycle
    ? { from: activeCycle.firstDay, to: activeCycle.lastDay }
    : mondayAlignedFourWeeks(now);
  const windowSource: MyAttendanceWindowSource = activeCycle ? "cycle" : "fourWeeks";
  const [rollCalls, rates] = await Promise.all([
    myRollCalls(supabase),
    supabase.rpc("my_attendance_rate", {
      p_from: localToDate(`${window.from}T00:00`).toISOString(),
      p_until: localToDate(`${nextDayKey(window.to)}T00:00`).toISOString(),
    }),
  ]);
  const rate = (check(rates).data ?? [])[0];
  return {
    window,
    windowSource,
    levels: rate ? { lower: rate.yellow_from, upper: rate.green_from } : null,
    rate: rate ? rateOf(Number(rate.weight_sum), rate.counted) : null,
    rollCalls,
  };
}

/**
 * The signed-in Student account's own marked saved Roll calls, newest first: those started from
 * facility day `from` on, else every one; at most `limit` when given. Empty for anyone else.
 */
export async function myRollCalls(
  supabase: Supabase,
  { from, limit }: { from?: string; limit?: number } = {},
): Promise<MyRollCall[]> {
  const query = supabase.rpc("my_attendance", from ? { p_from: localToDate(`${from}T00:00`).toISOString() } : {});
  const rows = check(await (limit === undefined ? query : query.limit(limit))).data ?? [];
  return rows.map((r) => ({
    rollCallId: Number(r.roll_call_id),
    title: r.title,
    startedAt: r.started_at,
    mark: {
      id: Number(r.mark_id),
      key: r.mark_key as MarkKey | null,
      name: r.mark_name,
      code: r.mark_code,
      color: r.mark_color,
    },
  }));
}
