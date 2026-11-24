// Which week My week shows: this week or the next one (see docs/CONTEXT.md). Pure: no database.
// The page reads the week through the board-read module (board.week) at weekInstant().
import { firstParam } from "@/lib/search-params";
import { localDayKey, localToDate, localWeekday } from "@/lib/time";

export type ShownWeek = "this" | "next";

/** The `?week=` value: "next" for next week, this week for anything else. */
export function shownWeek(value: string | string[] | undefined): ShownWeek {
  const text = firstParam(value);
  return text === "next" ? "next" : "this";
}

/**
 * An instant in the shown week: now for this week; for next week, the facility-local midnight
 * starting the Monday after this week.
 */
export function weekInstant(now: Date, week: ShownWeek): Date {
  if (week === "this") return now;
  const [y, m, d] = localDayKey(now).split("-").map(Number);
  const monday = new Date(Date.UTC(y, m - 1, d + 8 - localWeekday(now)));
  return localToDate(`${monday.toISOString().slice(0, 10)}T00:00`);
}
