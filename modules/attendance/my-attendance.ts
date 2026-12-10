// A Student account's own attendance (docs/CONTEXT.md, "My attendance"; ADR 0012): the one read
// behind the My attendance page and the 4-week calendar on student Home, so both always agree.
//
//   import { myAttendance, myRollCalls } from "@/modules/attendance/my-attendance";
//   const mine = await myAttendance(supabase); // { window, windowSource, levels, rate, rollCalls }
//   const recent = await myRollCalls(supabase, { from: "2026-11-16" }); // Home's calendar
//
// Both RPCs are `security definer` and resolve the caller through current_student_id()
// (20270201000000_attendance_my_rate_from_cells.sql): staff, pending users, unlinked accounts and
// inactive Students get an empty list, no levels and no rate. `my_attendance` hands over the
// caller's own marks with their current Mark weights, and the rate comes from the same Attendance
// rate module (rate.ts) as every staff rate, over every row inside the window (read page by page,
// past the API's row cap). So Mark weights do reach the Student account, through `my_attendance`
// (ADR 0010, update of 2026-12-10), but they are not passed into page data: `MyRollCall` doesn't
// carry them.
import "server-only";
import { check } from "@/lib/action";
import { currentForDay } from "@/lib/cycles-server";
import type { Supabase } from "@/lib/supabase";
import { localDayKey, localToDate } from "@/lib/time";
import { mondayAlignedFourWeeks } from "./four-weeks";
import type { MarkKey } from "./lists";
import type { MyAttendanceWindowSource } from "./my-attendance-window";
import { attendanceRates, type Levels, type Rate } from "./rate";
import { readAllPages } from "./report";
import { cyclePeriod, periodBounds, type Period } from "./report-period";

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
  const window = activeCycle ? cyclePeriod(activeCycle) : mondayAlignedFourWeeks(now);
  const windowSource: MyAttendanceWindowSource = activeCycle ? "cycle" : "fourWeeks";
  const { from, until } = periodBounds(window);
  const [rows, windowRows, levelRows] = await Promise.all([
    myRows(supabase),
    readAllPages((start, end) => supabase.rpc("my_attendance", { p_from: from.toISOString() }).range(start, end)),
    supabase.rpc("my_rate_levels").then(check),
  ]);
  const levels = levelRows.data[0];
  if (!levels) return { window, windowSource, levels: null, rate: null, rollCalls: rows.map(toMyRollCall) };

  const inWindow = windowRows.filter((r) => Date.parse(r.started_at) < until.getTime());
  const rates = attendanceRates({
    cells: inWindow.map((r) => ({ studentId: ME, rollCallId: r.roll_call_id, markId: r.mark_id })),
    marks: inWindow.map((r) => ({ id: r.mark_id, weight: r.weight })),
  });
  return {
    window,
    windowSource,
    levels: { lower: levels.yellow_from, upper: levels.green_from },
    rate: rates.byStudent.get(ME) ?? null,
    rollCalls: rows.map(toMyRollCall),
  };
}

/** The one student `my_attendance` is about, as the rate module's student id. */
const ME = 0;

/** The caller's own marked saved Roll calls as `my_attendance` returns them, current weights included. */
async function myRows(supabase: Supabase, { from, limit }: { from?: string; limit?: number } = {}) {
  const query = supabase.rpc("my_attendance", from ? { p_from: localToDate(`${from}T00:00`).toISOString() } : {});
  return check(await (limit === undefined ? query : query.limit(limit))).data ?? [];
}

function toMyRollCall(r: Awaited<ReturnType<typeof myRows>>[number]): MyRollCall {
  return {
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
  };
}

/**
 * The signed-in Student account's own marked saved Roll calls, newest first: those started from
 * facility day `from` on, else every one; at most `limit` when given. Empty for anyone else.
 */
export async function myRollCalls(
  supabase: Supabase,
  options: { from?: string; limit?: number } = {},
): Promise<MyRollCall[]> {
  return (await myRows(supabase, options)).map(toMyRollCall);
}
