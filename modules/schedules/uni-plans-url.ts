// The Uni plans section's URL (`/submissions`): its schedule flags, sort and links. Client-safe, so
// the section's client filters build the same links; the reads are the Uni plan module's
// (`statusAll` in modules/schedules/uni-plan.ts).

/**
 * The schedule kinds of Needs attention (docs/CONTEXT.md), in the order the Uni plans section
 * offers them.
 */
export const SCHEDULE_FLAGS = ["noUniPlan", "outOfDate", "noTravelTime", "paused"] as const;

export type ScheduleFlag = (typeof SCHEDULE_FLAGS)[number];

/** By when the Uni plan last changed, oldest first ("asc") or newest first; null: by name. */
export type UniPlanSort = "asc" | "desc" | null;

/** The flag in the URL's `attention`, or null for none (or anything that isn't one schedule flag). */
export function scheduleFlagFilter(value: string | string[] | undefined): ScheduleFlag | null {
  return (SCHEDULE_FLAGS as readonly string[]).includes(value as string) ? (value as ScheduleFlag) : null;
}

/** The sort in the URL's `sort`, or null for none (by name). */
export function uniPlanSort(value: string | string[] | undefined): UniPlanSort {
  return value === "asc" || value === "desc" ? value : null;
}

/** The Uni plans section with its Group filter (`public_id`), flag filter and sort (each null for none). */
export function uniPlansHref({
  group,
  attention,
  sort,
}: {
  group: string | null;
  attention: ScheduleFlag | null;
  sort: UniPlanSort;
}): string {
  const params = new URLSearchParams();
  if (group !== null) params.set("group", group);
  if (attention !== null) params.set("attention", attention);
  if (sort !== null) params.set("sort", sort);
  const query = params.toString();
  return query ? `/submissions?${query}` : "/submissions";
}
