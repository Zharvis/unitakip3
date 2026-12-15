// What staff Home's attendance part shows (ADR 0016): the Attendance rate today and this
// facility-local week (Monday to Sunday), and the daily rate of the last 14 days, all counted by
// the rate module from the cells of saved Roll calls only (`report.savedCells`).
import "server-only";
import type { Supabase } from "@/lib/supabase";
import { localDayKey } from "@/lib/time";
import * as lists from "./lists";
import { dailyRates, lastDays, periodRate, type DatedCell, type Levels } from "./rate";
import { quickPeriod, type Period } from "./report-period";
import { savedCells } from "./report";

export const TREND_DAYS = 14;

export type HomeRates = {
  levels: Levels;
  today: { period: Period; percent: number | null };
  week: { period: Period; percent: number | null };
  /** One entry per facility-local day, oldest first, ending today; a null percent is a gap. */
  trend: { day: string; percent: number | null }[];
  /** The 14 days, for the Report link. */
  trendPeriod: Period;
};

/** The rates for `now`, or null for anyone who can't read Attendance settings (not staff). */
export async function homeRates(supabase: Supabase, now: Date): Promise<HomeRates | null> {
  const days = lastDays(now, TREND_DAYS);
  const today = { from: localDayKey(now), to: localDayKey(now) };
  const week = quickPeriod("thisWeek", now);
  const trendPeriod = { from: days[0], to: days[days.length - 1] };
  // The week can start before the trend does, but not the other way round on a Monday: read both.
  const window = { from: week.from < trendPeriod.from ? week.from : trendPeriod.from, to: week.to > today.to ? week.to : today.to };

  const [levels, marks, saved] = await Promise.all([lists.rateLevels(supabase), lists.weightedMarks(supabase), savedCells(supabase, { period: window })]);
  if (!levels) return null;

  const startedAt = new Map(saved.rollCalls.map((r) => [r.id, r.startedAt]));
  const cells: DatedCell[] = saved.cells.map((c) => ({ ...c, startedAt: startedAt.get(c.rollCallId)! }));
  return {
    levels,
    today: { period: today, percent: periodRate({ cells, marks, period: today }) },
    week: { period: week, percent: periodRate({ cells, marks, period: week }) },
    trend: dailyRates({ cells, marks, days }),
    trendPeriod,
  };
}
