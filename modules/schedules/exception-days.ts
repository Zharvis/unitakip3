// The Exceptions overview's period (upcoming or past) and its grouping by day. Pure: no database.
import { firstParam } from "@/lib/search-params";
import { localDayKey, localToDate, localWeekday, shiftDayKey } from "@/lib/time";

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

/** The facility-local midnight starting the day `offset` days after `now`'s (negative: before). */
function midnight(now: Date, offset: number): Date {
  return localToDate(`${shiftDayKey(localDayKey(now), offset)}T00:00`);
}

/** The end of a period of today and the next `days` days: the facility-local midnight after its last day. */
export function periodEnd(now: Date, days: number): Date {
  return midnight(now, days + 1);
}

/** The past ranges to look back on: last calendar week (Monday to Sunday) and the last 30 days. */
export const PAST_RANGES = ["week", "30"] as const;
export type PastRange = (typeof PAST_RANGES)[number];

/** The overview's period: today and the next `days` days, or a past range. */
export type OverviewPeriod = { kind: "upcoming"; days: number } | { kind: "past"; range: PastRange };

/** The period from the URL: a known `?past=` range, otherwise the upcoming `?days=` (see periodDays). */
export function overviewPeriod(sp: { days?: string | string[]; past?: string | string[] }): OverviewPeriod {
  const past = firstParam(sp.past);
  const range = PAST_RANGES.find((r) => r === past);
  return range ? { kind: "past", range } : { kind: "upcoming", days: periodDays(sp.days) };
}

/**
 * The instants a period covers: upcoming from now to periodEnd; last week from the Monday before
 * this week's to this week's (facility-local midnights); the last 30 days from the midnight 30
 * days ago until now.
 */
export function periodWindow(now: Date, period: OverviewPeriod): { from: Date; until: Date } {
  if (period.kind === "upcoming") return { from: now, until: periodEnd(now, period.days) };
  if (period.range === "week") {
    const monday = midnight(now, 1 - localWeekday(now));
    return { from: midnight(monday, -7), until: monday };
  }
  return { from: midnight(now, -30), until: now };
}

type Timed = { startsAt: string; endsAt: string };

/**
 * Whether an Exception has ended at `now`: its end is not part of it, so one ending this very
 * moment has (as on the board). Ended Exceptions are listed dimmed and read-only on the overview.
 */
export function isEnded(e: Pick<Timed, "endsAt">, now: Date): boolean {
  return new Date(e.endsAt).getTime() <= now.getTime();
}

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
    if (isEnded(e, now)) continue;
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

/**
 * Groups Exceptions (ordered by start) for looking back: under the facility-local day they start,
 * the newest day first, by start within a day. Ended or not, each is listed once.
 */
export function pastByDay<T extends Timed>(list: readonly T[]): { day: string; items: T[] }[] {
  const days: { day: string; items: T[] }[] = [];
  for (const e of list) {
    const day = localDayKey(e.startsAt);
    if (days.at(-1)?.day !== day) days.push({ day, items: [] });
    days.at(-1)!.items.push(e);
  }
  return days.reverse();
}
