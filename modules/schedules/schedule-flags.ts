// The schedule kinds of Needs attention (docs/CONTEXT.md): what is missing or worth a look in a
// Student's schedule data, for the Uni plans section to count and filter. Pure, so the section and
// its tests read it the same way.
import { lacksUniPlan } from "./needs-attention";

/** The flags, in the order the Uni plans section offers them. */
export const SCHEDULE_FLAGS = ["noUniPlan", "outOfDate", "noTravelTime", "paused"] as const;

export type ScheduleFlag = (typeof SCHEDULE_FLAGS)[number];

/** What the classifier reads of a Student. */
export type ScheduleFlagStudent = {
  isActive: boolean;
  /** How many entries their Uni plan has. */
  uniEntries: number;
  /** The status of their latest Uni plan submission, null when they never sent one. */
  latestSubmission: Parameters<typeof lacksUniPlan>[1];
  /** Their Travel time in minutes, null when not set. */
  travelMinutes: number | null;
  /** Their outside-paused switch. */
  outsidePaused: boolean;
  /** Their Uni plan is out of date (`isOutOfDate` in needs-attention.ts). */
  uniPlanOutOfDate: boolean;
};

/** The schedule flags of one Student; none for an inactive Student, who doesn't affect the board. */
export function scheduleFlags(s: ScheduleFlagStudent): Set<ScheduleFlag> {
  const flags = new Set<ScheduleFlag>();
  if (!s.isActive) return flags;
  if (lacksUniPlan(s.uniEntries, s.latestSubmission)) flags.add("noUniPlan");
  if (s.uniPlanOutOfDate) flags.add("outOfDate");
  if (s.travelMinutes === null) flags.add("noTravelTime");
  if (s.outsidePaused) flags.add("paused");
  return flags;
}

/** How many of the given flag sets have each flag. */
export function countScheduleFlags(all: Iterable<ReadonlySet<ScheduleFlag>>): Record<ScheduleFlag, number> {
  const counts: Record<ScheduleFlag, number> = { noUniPlan: 0, outOfDate: 0, noTravelTime: 0, paused: 0 };
  for (const flags of all) for (const f of flags) counts[f]++;
  return counts;
}

/** The flag in the URL's `attention`, or null for none (or anything that isn't one schedule flag). */
export function scheduleFlagFilter(value: string | string[] | undefined): ScheduleFlag | null {
  return (SCHEDULE_FLAGS as readonly string[]).includes(value as string) ? (value as ScheduleFlag) : null;
}
