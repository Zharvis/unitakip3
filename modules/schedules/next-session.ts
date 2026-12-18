// A Group or Club's next session: the soonest start of its active plan's entries from now on, as
// its list card shows it ("Today 18:00 · Music room", "Tomorrow 10:00 · Hall", "Wed 18:00 · Hall").
// Days and times are facility-local; an entry starting right now still counts as next.
import type { I18n } from "@/lib/i18n/core";
import { hhmm, localWeekday, zonedParts } from "@/lib/time";

export type SessionEntry = { weekday: number; start_time: string; location: string };

const pad2 = (n: number) => String(n).padStart(2, "0");

/** The next session of a plan's entries, or null for a plan without entries. */
export function nextSessionText(
  { t, f }: Pick<I18n, "t" | "f">,
  entries: readonly SessionEntry[],
  now: string | Date,
): string | null {
  const today = localWeekday(now);
  const p = zonedParts(now);
  const clock = `${pad2(p.hour)}:${pad2(p.minute)}`;
  let best: { entry: SessionEntry; inDays: number } | null = null;
  for (const entry of entries) {
    let inDays = (entry.weekday - today + 7) % 7;
    if (inDays === 0 && hhmm(entry.start_time) < clock) inDays = 7;
    if (
      !best ||
      inDays < best.inDays ||
      (inDays === best.inDays && hhmm(entry.start_time) < hhmm(best.entry.start_time))
    ) {
      best = { entry, inDays };
    }
  }
  if (!best) return null;
  const time = f.clock(best.entry.start_time);
  const when =
    best.inDays === 0
      ? t("board.todayAt", { time })
      : best.inDays === 1
        ? t("board.tomorrowAt", { time })
        : t("groups.onDayAt", { day: f.weekday(best.entry.weekday, "short"), time });
  return t("groups.nextSession", { when, location: best.entry.location });
}
