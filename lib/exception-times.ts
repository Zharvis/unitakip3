import { dateToLocal } from "@/lib/time";

const QUARTER_HOUR_MS = 15 * 60_000;
const HOUR_MS = 60 * 60_000;

/**
 * The exception form's start and end when it opens at a shown instant (the board's "Add
 * exception"): the instant rounded down to the quarter hour, and one hour later. Both are
 * facility-local "YYYY-MM-DDTHH:mm". The facility's offset is whole hours, so rounding the absolute
 * instant rounds its wall time too.
 */
export function defaultExceptionTimes(instant: string | Date): { startsAt: string; endsAt: string } {
  const start = Math.floor(new Date(instant).getTime() / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
  return { startsAt: dateToLocal(new Date(start)), endsAt: dateToLocal(new Date(start + HOUR_MS)) };
}
