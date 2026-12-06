// A Student account's own attendance (docs/CONTEXT.md, "My attendance"; ADR 0012): the one read
// behind the My attendance page and the 4-week calendar on student Home, so both always agree.
//
//   import { myAttendance } from "@/modules/attendance/my-attendance";
//   const mine = await myAttendance(supabase); // { window, levels, rate, rollCalls }
//
// Both RPCs are `security definer` and resolve the caller through current_student_id()
// (20270118000000_attendance_my_attendance.sql): staff, pending users, unlinked accounts and
// inactive Students get an empty list and no rate. Mark weights never leave the database for
// non-staff callers, so SQL sums the counted marks' weights and the shared `rateOf` (rate.ts)
// divides, as for the staff Report: both rates agree for the same period.
import "server-only";
import { check } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { localToDate, nextDayKey } from "@/lib/time";
import { lastFourWeeks } from "./four-weeks";
import type { MarkKey } from "./lists";
import { rateOf, type Levels, type Rate } from "./rate";
import type { Period } from "./report-period";

/** One saved Roll call in which the student was given a mark, with its current mark. */
export type MyRollCall = {
  rollCallId: number;
  title: string;
  startedAt: string;
  mark: { id: number; key: MarkKey | null; name: string; code: string; color: string };
};

export type MyAttendance = {
  /** The last 4 weeks (facility days, inclusive) the rate covers and Home's calendar shows. */
  window: Period;
  /** Rate band levels, or null when the caller isn't an active, linked Student account. */
  levels: Levels | null;
  /** Attendance rate over `window` (unrounded), or null when nothing in it counts. */
  rate: Rate | null;
  /** Every marked saved Roll call, newest first (not limited to `window`). */
  rollCalls: MyRollCall[];
};

/** The signed-in Student account's own attendance; empty for anyone else. */
export async function myAttendance(supabase: Supabase, { now = new Date() }: { now?: Date } = {}): Promise<MyAttendance> {
  const window = lastFourWeeks(now);
  const [list, rates] = await Promise.all([
    supabase.rpc("my_attendance"),
    supabase.rpc("my_attendance_rate", {
      p_from: localToDate(`${window.from}T00:00`).toISOString(),
      p_until: localToDate(`${nextDayKey(window.to)}T00:00`).toISOString(),
    }),
  ]);
  const rows = check(list).data ?? [];
  const rate = (check(rates).data ?? [])[0];
  return {
    window,
    levels: rate ? { lower: rate.yellow_from, upper: rate.green_from } : null,
    rate: rate ? rateOf(Number(rate.weight_sum), rate.counted) : null,
    rollCalls: rows.map((r) => ({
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
    })),
  };
}
