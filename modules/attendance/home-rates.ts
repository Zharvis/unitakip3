// What staff Home's attendance part shows (ADR 0016): the Attendance rate today and this
// facility-local week (Monday to Sunday), and the daily rates of the last 7 days against the 7
// before, all counted by the rate module from the Cells of saved Roll calls, which the database
// hands over counted per Roll call and mark (`rateMarkCounts`) rather than one by one.
import "server-only";
import type { Supabase } from "@/lib/supabase";
import { localDayKey } from "@/lib/time";
import { dailyRates, lastDays, periodRate, weekOverWeek, WEEK_DAYS, type Levels, type WeekOverWeekDay } from "./rate";
import { rateMarkCounts } from "./rate-cells";
import { quickPeriod, type Period } from "./report-period";

/** The trend's days: this week's 7 and the 7 before, to compare with. */
export const TREND_DAYS = 2 * WEEK_DAYS;

export type HomeRates = {
  levels: Levels;
  today: { period: Period; percent: number | null };
  week: { period: Period; percent: number | null };
  /** The last 7 facility-local days, oldest first and ending today, each with the same weekday a week earlier. */
  trend: WeekOverWeekDay[];
  /** The 14 days, for the Report link. */
  trendPeriod: Period;
};

/** The rates for `now`, or null for anyone but staff. */
export async function homeRates(supabase: Supabase, now: Date): Promise<HomeRates | null> {
  const days = lastDays(now, TREND_DAYS);
  const today = { from: localDayKey(now), to: localDayKey(now) };
  const week = quickPeriod("thisWeek", now);
  const trendPeriod = { from: days[0], to: days[days.length - 1] };
  // The week can start before the trend does, but not the other way round on a Monday: read both.
  const window = { from: week.from < trendPeriod.from ? week.from : trendPeriod.from, to: week.to > today.to ? week.to : today.to };

  const loaded = await rateMarkCounts(supabase, window);
  if (!loaded) return null;
  const { levels, counts: cells, marks } = loaded;
  return {
    levels,
    today: { period: today, percent: periodRate({ cells, marks, period: today }) },
    week: { period: week, percent: periodRate({ cells, marks, period: week }) },
    trend: weekOverWeek(dailyRates({ cells, marks, days })),
    trendPeriod,
  };
}
