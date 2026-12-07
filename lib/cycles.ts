// Pure, client-safe domain model for Core Cycles (see docs/CONTEXT.md, "Cycle"):
// validation, localized date-range labels, current/upcoming vs past partitioning, and exact
// period-matching helpers.
// Server-side reads and admin writes live in lib/cycles-server.ts; the range-calendar UI model
// lives in lib/cycle-range-calendar.ts.
import { UserError, str } from "@/lib/action";
import type { I18n } from "@/lib/i18n/core";
import { isDayKey } from "@/lib/time";

/** Inclusive facility-local day range ("YYYY-MM-DD", Europe/Berlin) of one Cycle. */
export type CycleRange = { firstDay: string; lastDay: string };

/** One scheduled facility Cycle, identified by its database id and inclusive day bounds. */
export type Cycle = CycleRange & { id: number };

/** Validates and normalizes `firstDay` and `lastDay` ("YYYY-MM-DD") for persistence. */
export function validateCycleRange(firstDay: string, lastDay: string): { first_day: string; last_day: string } {
  const first_day = firstDay.trim();
  const last_day = lastDay.trim();
  if (!isDayKey(first_day) || !isDayKey(last_day)) throw new UserError("errors.invalidDays");
  if (last_day < first_day) throw new UserError("errors.cycleOrder");
  return { first_day, last_day };
}

/** Reads and validates `first_day` and `last_day` from an add/edit Cycle form. Throws `UserError`. */
export function cycleFromForm(form: FormData): { first_day: string; last_day: string } {
  return validateCycleRange(str(form, "first_day"), str(form, "last_day"));
}

/** Formats a Cycle as a single localized date (when single-day) or a localized date range. */
export function cycleLabel({ t, f }: Pick<I18n, "t" | "f">, cycle: CycleRange): string {
  return cycle.firstDay === cycle.lastDay
    ? f.isoDate(cycle.firstDay)
    : t("cycles.days", { from: f.isoDate(cycle.firstDay), to: f.isoDate(cycle.lastDay) });
}

/** Whether `day` ("YYYY-MM-DD", facility-local) falls within `cycle` (inclusive). */
export function isCycleCoveringDay(cycle: CycleRange, day: string): boolean {
  return cycle.firstDay <= day && day <= cycle.lastDay;
}

/** Returns the Cycle covering `day` ("YYYY-MM-DD", facility-local), or `null` when none covers it. */
export function cycleCoveringDay<C extends CycleRange>(cycles: readonly C[], day: string): C | null {
  return cycles.find((c) => isCycleCoveringDay(c, day)) ?? null;
}

/**
 * Splits `cycles` relative to `today` ("YYYY-MM-DD", facility-local) into:
 * - `currentAndUpcoming`: `lastDay >= today`, sorted ascending by `firstDay`
 * - `past`: `lastDay < today`, sorted newest-first by `firstDay`
 */
export function partitionCycles<C extends CycleRange>(
  cycles: readonly C[],
  today: string,
): { currentAndUpcoming: C[]; past: C[] } {
  const currentAndUpcoming: C[] = [];
  const past: C[] = [];
  for (const cycle of cycles) {
    if (cycle.lastDay >= today) currentAndUpcoming.push(cycle);
    else past.push(cycle);
  }
  currentAndUpcoming.sort((a, b) => a.firstDay.localeCompare(b.firstDay));
  past.sort((a, b) => b.firstDay.localeCompare(a.firstDay));
  return { currentAndUpcoming, past };
}

/** Returns a copy of `cycles` ordered newest-first by `firstDay`. */
export function cyclesNewestFirst<C extends Pick<Cycle, "firstDay">>(cycles: readonly C[]): C[] {
  return [...cycles].sort((a, b) => b.firstDay.localeCompare(a.firstDay));
}

/** Returns the Cycle matching `period` (`firstDay === from && lastDay === to`) exactly, or `null`. */
export function matchingCycle<C extends CycleRange>(cycles: readonly C[], period: { from: string; to: string }): C | null {
  return cycles.find((c) => c.firstDay === period.from && c.lastDay === period.to) ?? null;
}
