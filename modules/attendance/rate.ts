// The Attendance rate (docs/CONTEXT.md, "Attendance rate" and "Mark weight"; ADR 0010): one
// student's attendance over a period, from their count per mark and the marks' current weights.
// Pure and client-safe.
//
//   import { average, band, rate } from "@/modules/attendance/rate";
//   const r = rate(row.counts, marks); // { percent: 92.6, counted: 27 } or null
//   band(r.percent, levels); // "green" | "yellow" | "red"
import type { I18n } from "@/lib/i18n/core";
import { firstParam } from "@/lib/search-params";

/** Mark weights and Rate band levels are whole percentages from 0 to 100, in steps of this. */
export const PERCENT_STEP = 5;

/** Whether `n` is such a percentage: whole, 0–100, in steps of `PERCENT_STEP`. */
export const isPercentStep = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 100 && n % PERCENT_STEP === 0;

/** A percentage (0–100) as the locale writes it, e.g. "92%". */
export const formatPercent = (t: I18n["t"], value: number): string => t("attendance.percent", { value: value / 100 });

/** A mark's weight: a whole percentage (0–100, in steps of 5), or null for Not counted. */
export type Weighted = { id: number; weight: number | null };

/** A student's rate in percent (unrounded, 0–100) and how many Roll calls counted toward it. */
export type Rate = { percent: number; counted: number };

/**
 * The rate from `counts` (mark id → how often the student got it; unmarked is never in it): the
 * sum of the weights of the counted marks over how many there are. Not counted marks, and marks
 * not in `marks`, are left out on both sides. Null when nothing counted.
 */
export function rate(counts: Readonly<Record<number, number>>, marks: readonly Weighted[]): Rate | null {
  const weights = new Map(marks.map((m) => [m.id, m.weight]));
  let sum = 0;
  let counted = 0;
  for (const [id, n] of Object.entries(counts)) {
    const weight = weights.get(Number(id));
    if (weight === null || weight === undefined || n <= 0) continue;
    sum += weight * n;
    counted += n;
  }
  return counted === 0 ? null : { percent: sum / counted, counted };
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

/**
 * The average Attendance rate of a set of students (a Report's Group section, or every row it
 * shows): the mean of their rates, each student counting equally however many Roll calls
 * counted for them. Students with no rate are skipped; null when none has one.
 *
 *   average(rows.map((r) => r.rate)); // 87.5 or null
 */
export function average(rates: readonly (Rate | null)[]): number | null {
  let sum = 0;
  let n = 0;
  for (const r of rates) {
    if (r === null) continue;
    sum += r.percent;
    n += 1;
  }
  return n === 0 ? null : sum / n;
}

/**
 * Orders students by Attendance rate for the Report's rate sort: lowest first (the unrounded
 * rate decides), students with no rate last, ties by name with `compare`.
 *
 *   rows.toSorted(byRate(f.compare))
 */
export function byRate(compare: (a: string, b: string) => number) {
  return (a: { name: string; rate: Rate | null }, b: { name: string; rate: Rate | null }): number => {
    const missing = (a.rate === null ? 1 : 0) - (b.rate === null ? 1 : 0);
    if (missing !== 0) return missing;
    const diff = a.rate && b.rate ? a.rate.percent - b.rate.percent : 0;
    return diff !== 0 ? diff : compare(a.name, b.name);
  };
}

/** How the Report orders the students in each Group section: by name (the default) or by rate. */
export type ReportSort = "name" | "rate";

/** The Report's sort from its `?sort=` search param: "rate" only when asked for, else "name". */
export function reportSort(value: string | string[] | undefined): ReportSort {
  return firstParam(value) === "rate" ? "rate" : "name";
}
