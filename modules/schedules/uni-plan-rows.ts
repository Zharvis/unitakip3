// The Uni plans section's status table (`/submissions`): one row per active Student with their
// Uni plan's entries, when it last changed and their schedule flags. Pure, so the page and its
// tests read it the same way.
import type { GroupKind } from "@/lib/group-kind";
import {
  SCHEDULE_FLAGS,
  countScheduleFlags,
  scheduleFlags,
  type ScheduleFlag,
  type ScheduleFlagStudent,
} from "./schedule-flags";

/** By when the Uni plan last changed, oldest first ("asc") or newest first; null: by name. */
export type UniPlanSort = "asc" | "desc" | null;

type RowGroup = { id: number; name: string; color: string | null; kind: GroupKind };

/** What the table reads of a Student. */
export type UniPlanStudent<G extends RowGroup = RowGroup> = ScheduleFlagStudent & {
  id: number;
  name: string;
  /** Their Group and Clubs. */
  groups: readonly G[];
  /** When their Uni plan last changed (an ISO timestamp); null for never. */
  lastChanged: string | null;
};

export type UniPlanRow<G extends RowGroup = RowGroup> = {
  id: number;
  name: string;
  /** Their Group; null when they have none (Clubs don't count). */
  group: G | null;
  uniEntries: number;
  lastChanged: string | null;
  /** Their schedule flags, in the order the section offers them. */
  flags: ScheduleFlag[];
};

/**
 * The table's rows and the count of each schedule flag. Only active Students are listed. The
 * Group filter (a Group or Club id) narrows both the rows and the counts to its members; the flag
 * filter then narrows the rows only, so the counts keep saying what the other filters would show.
 * Rows are A–Z by name, or by last change (never is the oldest) with ties by name.
 */
export function uniPlanRows<G extends RowGroup>(
  students: readonly UniPlanStudent<G>[],
  { groupId, flag, sort }: { groupId: number | null; flag: ScheduleFlag | null; sort: UniPlanSort },
  compare: (a: string, b: string) => number,
): { rows: UniPlanRow<G>[]; counts: Record<ScheduleFlag, number> } {
  const inGroup = students
    .filter((s) => s.isActive && (groupId === null || s.groups.some((g) => g.id === groupId)))
    .map((s) => ({ s, flags: scheduleFlags(s) }));
  const counts = countScheduleFlags(inGroup.map((r) => r.flags));

  const at = (changed: string | null) => (changed === null ? -Infinity : Date.parse(changed));
  const sign = sort === "asc" ? 1 : sort === "desc" ? -1 : 0;
  const rows = inGroup
    .filter((r) => flag === null || r.flags.has(flag))
    .map(({ s, flags }) => ({
      id: s.id,
      name: s.name,
      group: s.groups.find((g) => g.kind === "group") ?? null,
      uniEntries: s.uniEntries,
      lastChanged: s.lastChanged,
      flags: SCHEDULE_FLAGS.filter((f) => flags.has(f)),
    }))
    .sort((a, b) => {
      const [x, y] = [at(a.lastChanged), at(b.lastChanged)];
      // Equal also covers two "never" (-Infinity), whose difference would be NaN.
      return (x === y ? 0 : sign * (x < y ? -1 : 1)) || compare(a.name, b.name);
    });
  return { rows, counts };
}

/** The sort in the URL's `sort`, or null for none (by name). */
export function uniPlanSort(value: string | string[] | undefined): UniPlanSort {
  return value === "asc" || value === "desc" ? value : null;
}

/** The Uni plans section with its Group filter, flag filter and sort (each null for none). */
export function uniPlansHref({
  group,
  attention,
  sort,
}: {
  group: number | null;
  attention: ScheduleFlag | null;
  sort: UniPlanSort;
}): string {
  const params = new URLSearchParams();
  if (group !== null) params.set("group", String(group));
  if (attention !== null) params.set("attention", attention);
  if (sort !== null) params.set("sort", sort);
  const query = params.toString();
  return query ? `/submissions?${query}` : "/submissions";
}
