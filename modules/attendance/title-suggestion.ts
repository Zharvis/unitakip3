// Which Roll call title New roll call preselects (docs/modules/attendance.md, "Roll call title"):
// the active title whose usual time (facility-local) is nearest to now, within 90 minutes either
// way and across midnight; a tie goes to the title first in list order. None when no title is
// that near. Pure and client-safe.
import { zonedParts } from "@/lib/time";

/** How far from now a title's usual time may be for it to be suggested. */
export const SUGGESTION_WINDOW_MINUTES = 90;

const DAY = 24 * 60;

type Candidate = { id: number; usualTime: string | null; retiredAt: string | null };

/** "HH:MM" or "HH:MM:SS" as minutes after midnight. */
const minutesOf = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

/** The id of the title to preselect at `now` among `titles` (in list order), or null. */
export function suggestTitle(titles: readonly Candidate[], now: Date = new Date()): number | null {
  const { hour, minute } = zonedParts(now);
  const current = hour * 60 + minute;
  let best: { id: number; distance: number } | null = null;
  for (const title of titles) {
    if (title.retiredAt !== null || title.usualTime === null) continue;
    const diff = Math.abs(minutesOf(title.usualTime) - current);
    const distance = Math.min(diff, DAY - diff);
    if (distance <= SUGGESTION_WINDOW_MINUTES && (best === null || distance < best.distance)) best = { id: title.id, distance };
  }
  return best?.id ?? null;
}
