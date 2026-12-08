// Shared Attendance rate primitives (docs/CONTEXT.md, "Attendance rate", "Mark weight" and
// "Rate band"): percentage step validation, locale formatting and Rate band classification.
// Pure and client-safe; used across Attendance reporting, Settings, History and RateValue.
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

/**
 * The Attendance rate from its two sides: the sum of the Mark weights of the counted marks and
 * how many there are (Not counted marks and unmarked rows already left out of both). No rate
 * with nothing counted. Every rate staff or a student sees goes through here.
 */
export function rateOf(weightSum: number, counted: number): Rate | null {
  return counted === 0 ? null : { percent: weightSum / counted, counted };
}

/** Arithmetic mean of non-null `Rate` percentages (unrounded, 0–100), or null when none counted. */
export function averageRates(rates: readonly (Rate | null)[]): number | null {
  let sum = 0;
  let counted = 0;
  for (const rate of rates) {
    if (rate === null) continue;
    sum += rate.percent;
    counted += 1;
  }
  return counted === 0 ? null : sum / counted;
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
