// What the exception form holds: its fields, the times it starts with and its presets. Pure and client-safe, so
// the form and the Exceptions module (modules/schedules/exceptions.ts, server-only) share one shape.
import { dateToLocal, dayWeekday, nextDayKey, shiftDayKey } from "@/lib/time";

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

/**
 * A removed Exception as it was listed, for putting it back (Undo): its Student and its fields, with
 * the times as the ISO instants it was read with rather than facility-local.
 */
export type RemovedException = ExceptionFields & { studentId: number };

type Times = Pick<ExceptionFields, "startsAt" | "endsAt">;

const QUARTER_HOUR_MS = 15 * 60_000;
const HOUR_MS = 60 * 60_000;

/**
 * The exception form's start and end when it opens at an instant (the board's shown time, else the
 * moment the dialog opens): the instant rounded down to the quarter hour, and one hour later. Both are
 * facility-local "YYYY-MM-DDTHH:mm". The facility's offset is whole hours, so rounding the absolute
 * instant rounds its wall time too.
 */
export function defaultExceptionTimes(instant: string | Date): Times {
  const start = Math.floor(new Date(instant).getTime() / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
  return { startsAt: dateToLocal(new Date(start)), endsAt: dateToLocal(new Date(start + HOUR_MS)) };
}

/** The exception form's preset chips, in the order the form shows them. */
export const EXCEPTION_PRESETS = ["restOfDay", "until22", "weekend"] as const;
export type ExceptionPreset = (typeof EXCEPTION_PRESETS)[number];

/**
 * The start and end a preset chip fills in, from `from` (facility-local "YYYY-MM-DDTHH:mm", the
 * form's opening start): the rest of that day (to midnight), until 22:00 that day (null from 22:00 on,
 * when it would end before it starts), or the weekend, Friday 17:00 to Sunday 18:00: the one under
 * way, else the coming one.
 */
export function exceptionPresetTimes(preset: ExceptionPreset, from: string): Times | null {
  const [day, time] = from.split("T");
  switch (preset) {
    case "restOfDay":
      return { startsAt: from, endsAt: `${nextDayKey(day)}T00:00` };
    case "until22":
      return time < "22:00" ? { startsAt: from, endsAt: `${day}T22:00` } : null;
    case "weekend": {
      const weekday = dayWeekday(day);
      const over = weekday === 7 && time >= "18:00";
      const friday = shiftDayKey(day, over ? 5 : 5 - weekday);
      return { startsAt: `${friday}T17:00`, endsAt: `${shiftDayKey(friday, 2)}T18:00` };
    }
  }
}
