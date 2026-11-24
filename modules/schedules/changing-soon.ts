import { localDayKey } from "@/lib/time";

/** How far ahead of the shown instant Changing soon looks. */
export const CHANGING_SOON_MINUTES = 60;

/** What Changing soon needs to know about a student: their name and the next block the board read. */
export type SoonStudent = {
  name: string;
  /** Where they go next (`board.next`); null when nothing changes before the end of tomorrow. */
  next: { startsAt: string; locationId: number; block: { label: string } } | null;
};

/** Students who move on at the same time to the same place, for the same reason. */
export type ChangeGroup<S extends SoonStudent> = {
  startsAt: string;
  locationId: number;
  /** The next block's location. */
  destination: string;
  /** The next block's label (Football, To Uni, an Exception's title). */
  label: string;
  students: S[];
};

/**
 * Changing soon: the students whose block changes within CHANGING_SOON_MINUTES after `instant` and on
 * the same facility-local day, grouped by when and where they go.
 */
export function changingSoon<S extends SoonStudent>({
  students,
  locations,
  instant,
  compare,
}: {
  students: readonly S[];
  locations: readonly { id: number; name: string }[];
  instant: string;
  compare: (a: string, b: string) => number;
}): ChangeGroup<S>[] {
  const names = new Map(locations.map((l) => [l.id, l.name]));
  const from = Date.parse(instant);
  const until = from + CHANGING_SOON_MINUTES * 60_000;
  const today = localDayKey(instant);
  const groups = new Map<string, ChangeGroup<S>>();
  for (const s of students) {
    if (!s.next) continue;
    const at = Date.parse(s.next.startsAt);
    // Within the hour, but only until the shown day's midnight: tomorrow's changes are left out.
    if (at < from || at > until || localDayKey(s.next.startsAt) !== today) continue;
    const { startsAt, locationId, block } = s.next;
    const key = JSON.stringify([startsAt, locationId, block.label]);
    const group = groups.get(key) ?? {
      startsAt,
      locationId,
      destination: names.get(locationId) ?? "",
      label: block.label,
      students: [],
    };
    group.students.push(s);
    groups.set(key, group);
  }
  const result = [...groups.values()].sort(
    (a, b) =>
      Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
      compare(a.destination, b.destination) ||
      compare(a.label, b.label),
  );
  for (const g of result) g.students.sort((a, b) => compare(a.name, b.name));
  return result;
}
