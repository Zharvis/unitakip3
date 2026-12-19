// When something starts or ends, said the same way across the Live board and its Exceptions card:
// "Today 17:00", "Tomorrow 10:00", or the full date and time further out. Days are facility-local.
import type { I18n } from "@/lib/i18n/core";
import { localDayKey, nextDayKey } from "@/lib/time";

type Day = "today" | "tomorrow" | "later";

function dayOf(iso: string | Date, now: string | Date): Day {
  const today = localDayKey(now);
  const day = localDayKey(iso);
  return day === today ? "today" : day === nextDayKey(today) ? "tomorrow" : "later";
}

/**
 * "Today 17:00" or "Tomorrow 10:00" for something `inDays` days from today (0 or 1); null further
 * out, where each caller says the day its own way. `time` is already formatted.
 */
export function soonAt(t: I18n["t"], inDays: number, time: string): string | null {
  if (inDays === 0) return t("board.todayAt", { time });
  if (inDays === 1) return t("board.tomorrowAt", { time });
  return null;
}

/** When something starts, relative to `now`: "Today 17:00", "Tomorrow 10:00" or "21.12.2026 17:00". */
export function startsWhen({ t, f }: Pick<I18n, "t" | "f">, iso: string | Date, now: string | Date): string {
  const day = dayOf(iso, now);
  return soonAt(t, day === "today" ? 0 : day === "tomorrow" ? 1 : -1, f.time(iso)) ?? f.dateTime(iso);
}

/**
 * Until when something runs, relative to `now`: "until 17:00" today (the day goes without saying
 * on a board of now), "until tomorrow 10:00", or "until 21.12.2026 17:00".
 */
export function untilWhen({ t, f }: Pick<I18n, "t" | "f">, iso: string | Date, now: string | Date): string {
  const day = dayOf(iso, now);
  if (day === "tomorrow") return t("board.untilTomorrow", { time: f.time(iso) });
  return t("board.untilTime", { time: day === "today" ? f.time(iso) : f.dateTime(iso) });
}
