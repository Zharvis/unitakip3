// How a timed Block's times read in a day list (My week, a Student account's Home): a whole day
// is "All day", and a Block running to midnight ends at "24:00", not "00:00".
import type { I18n } from "@/lib/i18n/core";
import { localDayKey, localToDate, nextDayKey, zonedParts } from "@/lib/time";
import type { Block } from "./block";

type Timed = { startsAt: string; endsAt: string };

const isMidnight = (iso: string) => {
  const p = zonedParts(iso);
  return p.hour === 0 && p.minute === 0;
};
const dayStart = (iso: string) => localToDate(`${localDayKey(iso)}T00:00`).getTime();

/**
 * The end of a Block that is going on at `from`: "24:00" when it ends at the midnight after
 * `from`'s day (a 12-hour clock keeps "12:00 AM"), otherwise its time.
 */
export function blockEnd(f: I18n["f"], endsAt: string, from: string | Date): string {
  const atNextMidnight = isMidnight(endsAt) && localDayKey(endsAt) === nextDayKey(localDayKey(from));
  return atNextMidnight && !f.is12h ? f.clock("24:00") : f.time(endsAt);
}

/** "All day" for a Block spanning its whole facility-local day, else its start and end. */
export function blockTimes({ t, f }: Pick<I18n, "t" | "f">, { startsAt, endsAt }: Timed): string {
  if (Date.parse(startsAt) === dayStart(startsAt) && isMidnight(endsAt) && localDayKey(endsAt) === nextDayKey(localDayKey(startsAt))) {
    return t("myWeek.allDay");
  }
  return t("myWeek.timeRange", { start: f.time(startsAt), end: blockEnd(f, endsAt, startsAt) });
}

/** Whether a day has nothing planned: no Blocks, or only the Facility by default, all day. */
export function isFreeDay(blocks: readonly (Timed & { block: Pick<Block, "source"> })[]): boolean {
  return blocks.every((b) => b.block.source === "default");
}

/**
 * The rest of a day at `now`: its Blocks not yet over, the current one first. Empty when only the
 * current one is left, since the now card already names it.
 */
export function restOfToday<B extends Timed>(day: readonly B[], now: Date): B[] {
  const rest = day.filter((b) => Date.parse(b.endsAt) > now.getTime());
  return rest.length === 1 && Date.parse(rest[0].startsAt) <= now.getTime() ? [] : rest;
}
