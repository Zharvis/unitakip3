// The Upcoming Exceptions overview's period and its grouping by day. Pure: no database.
import { firstParam } from "@/lib/search-params";
import { localDayKey, localToDate } from "@/lib/time";

/** The overview's period by default, and the widest it can be, in days after today. */
export const DEFAULT_DAYS = 14;
export const MAX_DAYS = 90;

/** The period's `?days=` value: a whole number of days, DEFAULT_DAYS when unreadable, at most MAX_DAYS. */
export function periodDays(value: string | string[] | undefined): number {
  const text = firstParam(value);
  if (!text || !/^\d+$/.test(text)) return DEFAULT_DAYS;
  const n = Number(text);
  return n < 1 ? DEFAULT_DAYS : Math.min(n, MAX_DAYS);
}

/** The end of a period of today and the next `days` days: the facility-local midnight after its last day. */
export function periodEnd(now: Date, days: number): Date {
  const [y, m, d] = localDayKey(now).split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1, d + days + 1));
  return localToDate(`${last.toISOString().slice(0, 10)}T00:00`);
}

type Timed = { startsAt: string; endsAt: string };

/**
 * Splits Exceptions (ordered by start) for the overview: those running at `now` under `now`, the
 * others under the facility-local day they start, days in order. One spanning several days is
 * listed once, on its first day. Ended ones are left out.
 */
export function byDay<T extends Timed>(list: readonly T[], now: Date): { now: T[]; days: { day: string; items: T[] }[] } {
  const at = now.getTime();
  const running: T[] = [];
  const days: { day: string; items: T[] }[] = [];
  for (const e of list) {
    if (new Date(e.endsAt).getTime() <= at) continue;
    if (new Date(e.startsAt).getTime() <= at) {
      running.push(e);
      continue;
    }
    const day = localDayKey(e.startsAt);
    if (days.at(-1)?.day !== day) days.push({ day, items: [] });
    days.at(-1)!.items.push(e);
  }
  return { now: running, days };
}
