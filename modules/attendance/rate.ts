// The Attendance rate module (docs/CONTEXT.md, "Attendance rate", "Mark weight" and "Rate band";
// ADR 0010): the one place every rate is counted and aggregated, plus percentage step validation,
// locale formatting and Rate band classification. Pure and client-safe; used across Attendance
// reporting, My attendance, Settings, History and RateValue.
import type { I18n } from "@/lib/i18n/core";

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

type Tally = { sum: number; counted: number };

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
  marks: readonly { id: number; weight: number | null }[];
  /** Student ids per section (e.g. per Group), for `bySection`. */
  sections?: readonly (readonly number[])[];
}): AttendanceRates {
  const weights = new Map(marks.map((m) => [m.id, m.weight]));
  const students = new Map<number, Tally>();
  const rollCalls = new Map<number, Tally>();

  for (const { studentId, rollCallId, markId } of cells) {
    const student = tallyOf(students, studentId);
    const rollCall = tallyOf(rollCalls, rollCallId);
    const weight = markId === null ? null : weights.get(markId);
    if (weight === null || weight === undefined) continue;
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
