// What the exception form holds: its fields and the times it starts with. Pure and client-safe, so
// the form and the Exceptions module (modules/schedules/exceptions.ts, server-only) share one shape.
import { dateToLocal } from "@/lib/time";

/**
 * What staff enter for an Exception, as the exception form sends it. Times are facility-local
 * "YYYY-MM-DDTHH:mm"; an empty note is none.
 */
export type ExceptionFields = {
  startsAt: string;
  endsAt: string;
  locationId: number;
  title: string;
  note: string | null;
};

type Times = Pick<ExceptionFields, "startsAt" | "endsAt">;

const QUARTER_HOUR_MS = 15 * 60_000;
const HOUR_MS = 60 * 60_000;

/**
 * The exception form's start and end when it opens at a shown instant (the board's "Add one-off
 * entry"): the instant rounded down to the quarter hour, and one hour later. Both are
 * facility-local "YYYY-MM-DDTHH:mm". The facility's offset is whole hours, so rounding the absolute
 * instant rounds its wall time too.
 */
export function defaultExceptionTimes(instant: string | Date): Times {
  const start = Math.floor(new Date(instant).getTime() / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
  return { startsAt: dateToLocal(new Date(start)), endsAt: dateToLocal(new Date(start + HOUR_MS)) };
}

/** The exception form's start and end where no instant is shown (student page, student list): today 09:00 to 10:00. */
export function todayExceptionTimes(now: Date): Times {
  const today = dateToLocal(now).slice(0, 11);
  return { startsAt: `${today}09:00`, endsAt: `${today}10:00` };
}
