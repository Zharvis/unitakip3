// Pure, client-safe date replacement for Staff backdating a Roll call (docs/CONTEXT.md, "Roll call"):
// swaps only the facility-local calendar day (YYYY-MM-DD in Europe/Berlin), preserves the existing
// wall-clock time of day (HH:mm:ss), and rejects future facility-local calendar days.
import { isDayKey, localDayKey, localToDate, zonedParts } from "@/lib/time";

export type ReplaceRollCallDayResult =
  | { ok: true; startedAt: string }
  | { ok: false; error: "invalid" | "future" };

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Computes the new `started_at` ISO timestamp when changing a Roll call's facility-local date to
 * `targetDay` (`YYYY-MM-DD`, `Europe/Berlin`) while keeping its existing wall-clock time of day.
 */
export function replaceRollCallDay(
  currentStartedAt: string,
  targetDay: string,
  now: Date = new Date(),
): ReplaceRollCallDayResult {
  if (!isDayKey(targetDay) || Number.isNaN(Date.parse(currentStartedAt))) {
    return { ok: false, error: "invalid" };
  }
  if (targetDay > localDayKey(now)) {
    return { ok: false, error: "future" };
  }

  const { hour, minute, second } = zonedParts(currentStartedAt);
  const atMinute = localToDate(`${targetDay}T${pad2(hour)}:${pad2(minute)}`);
  return { ok: true, startedAt: new Date(atMinute.getTime() + second * 1000).toISOString() };
}
