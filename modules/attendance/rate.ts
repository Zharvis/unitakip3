// The Attendance rate module (docs/CONTEXT.md, "Attendance rate", "Mark weight" and "Rate band";
// ADR 0010): the one place every rate is counted and aggregated, plus percentage step validation,
// locale formatting and Rate band classification. Pure and client-safe; used across Attendance
// reporting, My attendance, Settings, History and RateValue.
import type { I18n } from "@/lib/i18n/core";
import { localDayKey, shiftDayKey } from "@/lib/time";

/** Mark weights and Rate band levels are whole percentages from 0 to 100, in steps of this. */
export const PERCENT_STEP = 5;

/** Whether `n` is such a percentage: whole, 0–100, in steps of `PERCENT_STEP`. */
export const isPercentStep = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 100 && n % PERCENT_STEP === 0;

/** A percentage (0–100) as the locale writes it, e.g. "92%". */
export const formatPercent = (t: I18n["t"], value: number): string =>
  t("attendance.percent", { value: Math.round(value) });

/** A student's Attendance rate in percent (unrounded, 0–100) and how many Roll calls counted toward it. */
export type Rate = { percent: number; counted: number };

/** One student's place in one saved Roll call: the mark they got, or null for unmarked. */
export type RateCell = { studentId: number; rollCallId: number; markId: number | null };

export type AttendanceRates = {
  /** Every student with a cell, with their rate (null when nothing of theirs counted). */
  byStudent: Map<number, Rate | null>;
  /** Every Roll call with a cell: its counted marks pooled across students (0–100, unrounded), or null. */
  byRollCall: Map<number, number | null>;
  /** Each given section's equal-weight average of its students' rates, in the order given. */
  bySection: (number | null)[];
  /** Equal-weight average of every student's rate; students without a rate are skipped. */
  overall: number | null;
};

/** A Mark as the rate reads it: its current weight, or null when it is Not counted. */
export type RateMark = { id: number; weight: number | null };

type Tally = { sum: number; counted: number };

/** The weight each Mark counts with; unmarked cells and Not counted marks have none. */
function weightsOf(marks: readonly RateMark[]): (markId: number | null) => number | null {
  const weights = new Map(marks.map((m) => [m.id, m.weight]));
  return (markId) => (markId === null ? null : (weights.get(markId) ?? null));
}

/** The rate of marks pooled into one: the average of the counted marks' weights, or null with none counted. */
function pooledRate(markIds: Iterable<number | null>, marks: readonly RateMark[]): number | null {
  const weightOf = weightsOf(marks);
  const pool: Tally = { sum: 0, counted: 0 };
  for (const markId of markIds) {
    const weight = weightOf(markId);
    if (weight === null) continue;
    pool.sum += weight;
    pool.counted += 1;
  }
  return rateOf(pool)?.percent ?? null;
}

function rateOf({ sum, counted }: Tally): Rate | null {
  return counted === 0 ? null : { percent: sum / counted, counted };
}

function averageRates(rates: Iterable<Rate | null | undefined>): number | null {
  let sum = 0;
  let counted = 0;
  for (const rate of rates) {
    if (!rate) continue;
    sum += rate.percent;
    counted += 1;
  }
  return counted === 0 ? null : sum / counted;
}

function tallyOf(tallies: Map<number, Tally>, id: number): Tally {
  let tally = tallies.get(id);
  if (!tally) {
    tally = { sum: 0, counted: 0 };
    tallies.set(id, tally);
  }
  return tally;
}

/**
 * Every Attendance rate from Roll call cells (ADR 0010): a counted mark adds its current Mark
 * weight and 1; unmarked cells and Not counted marks (weight null) are left out of both sides;
 * retired marks count with their current weight. Per student, per Roll call (pooled over its
 * cells), per section and overall (each student counts equally, students without a rate skipped).
 * Trusts its input: pass only cells of saved Roll calls in the period. Every rate staff or a
 * student sees goes through here.
 */
export function attendanceRates({
  cells,
  marks,
  sections = [],
}: {
  cells: readonly RateCell[];
  marks: readonly RateMark[];
  /** Student ids per section (e.g. per Group), for `bySection`. */
  sections?: readonly (readonly number[])[];
}): AttendanceRates {
  const weightOf = weightsOf(marks);
  const students = new Map<number, Tally>();
  const rollCalls = new Map<number, Tally>();

  for (const { studentId, rollCallId, markId } of cells) {
    const student = tallyOf(students, studentId);
    const rollCall = tallyOf(rollCalls, rollCallId);
    const weight = weightOf(markId);
    if (weight === null) continue;
    for (const tally of [student, rollCall]) {
      tally.sum += weight;
      tally.counted += 1;
    }
  }

  const byStudent = new Map([...students].map(([id, tally]) => [id, rateOf(tally)]));
  return {
    byStudent,
    byRollCall: new Map([...rollCalls].map(([id, tally]) => [id, rateOf(tally)?.percent ?? null])),
    bySection: sections.map((ids) => averageRates(ids.map((id) => byStudent.get(id)))),
    overall: averageRates(byStudent.values()),
  };
}

/** A cell with the instant its Roll call started, so it can be placed on a facility-local day. */
export type DatedCell = RateCell & { startedAt: string };

/** The `count` facility-local days ending on the day of `now`, oldest first, as "YYYY-MM-DD". */
export function lastDays(now: Date, count: number): string[] {
  const today = localDayKey(now);
  return Array.from({ length: count }, (_, i) => shiftDayKey(today, i + 1 - count));
}

/**
 * The Attendance rate of each of `days` (facility-local, "YYYY-MM-DD"), in the order given: the
 * counted marks of all that day's cells pooled, by the same rule as `attendanceRates` (ADR 0010).
 * A day with nothing counted is null, a gap, never 0%. Pass only cells of saved Roll calls.
 */
export function dailyRates({
  cells,
  marks,
  days,
}: {
  cells: readonly DatedCell[];
  marks: readonly RateMark[];
  days: readonly string[];
}): DayRate[] {
  const markIdsByDay = new Map<string, (number | null)[]>(days.map((day) => [day, []]));
  for (const { startedAt, markId } of cells) markIdsByDay.get(localDayKey(startedAt))?.push(markId);
  return days.map((day) => ({ day, percent: pooledRate(markIdsByDay.get(day)!, marks) }));
}

/** Days in a week, for comparing each day with the same weekday a week earlier. */
export const WEEK_DAYS = 7;

export type DayRate = { day: string; percent: number | null };

/** One day of the last week with the same weekday a week earlier. */
export type WeekOverWeekDay = { current: DayRate; previous: DayRate };

/**
 * Pairs two weeks of consecutive daily rates (oldest first, as `dailyRates` gives them): each day of
 * the second week with the day 7 days before it, so the same weekday. Throws unless given exactly 14.
 */
export function weekOverWeek(days: readonly DayRate[]): WeekOverWeekDay[] {
  if (days.length !== 2 * WEEK_DAYS) throw new Error(`weekOverWeek needs ${2 * WEEK_DAYS} days, got ${days.length}`);
  return days.slice(WEEK_DAYS).map((current, i) => ({ current, previous: days[i] }));
}

/** The rate of all cells started on the facility-local days of `period` pooled, or null with nothing counted. */
export function periodRate({
  cells,
  marks,
  period,
}: {
  cells: readonly DatedCell[];
  marks: readonly RateMark[];
  period: { from: string; to: string };
}): number | null {
  const inPeriod = cells.filter((c) => {
    const day = localDayKey(c.startedAt);
    return day >= period.from && day <= period.to;
  });
  return pooledRate(inPeriod.map((c) => c.markId), marks);
}

/**
 * The two Rate band levels admins set (docs/CONTEXT.md, "Rate band"): yellow from `lower`, green
 * from `upper`, both whole percentages in steps of 5 with `lower` below `upper`.
 */
export type Levels = { lower: number; upper: number };

export type Band = "green" | "yellow" | "red";

/** A rate's Rate band: green at or above `upper`, yellow at or above `lower`, red below. Pass the unrounded rate. */
export function band(rate: number, levels: Levels): Band {
  if (rate >= levels.upper) return "green";
  if (rate >= levels.lower) return "yellow";
  return "red";
}
