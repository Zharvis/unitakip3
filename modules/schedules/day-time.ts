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

/** When something starts, relative to `now`: "Today 17:00", "Tomorrow 10:00" or "21.12.2026 17:00". */
export function startsWhen({ t, f }: Pick<I18n, "t" | "f">, iso: string | Date, now: string | Date): string {
  const day = dayOf(iso, now);
  if (day === "later") return f.dateTime(iso);
  return t(day === "today" ? "board.todayAt" : "board.tomorrowAt", { time: f.time(iso) });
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
