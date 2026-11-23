// Needs attention (docs/CONTEXT.md): which of a Student's data is missing or worth a look, so the
// student list can filter and count them. Pure, so the list and its tests read it the same way.
import type { Database } from "@/lib/database.types";
import type { GroupKind } from "@/lib/group-kind";
import { localDayKey } from "@/lib/time";

type SubmissionStatus = Database["public"]["Enums"]["uni_plan_submission_status"];

/** The flags, in the order the student list offers them. */
export const ATTENTION_FLAGS = ["noUniPlan", "outOfDate", "noTravelTime", "noGroup", "noAccount", "paused"] as const;

export type AttentionFlag = (typeof ATTENTION_FLAGS)[number];

/** What the classifier reads of a Student: what the student list loads. */
export type AttentionStudent = {
  isActive: boolean;
  /** How many entries their Uni plan has. */
  uniEntries: number;
  /** The status of their latest Uni plan submission, null when they never sent one. */
  latestSubmission: SubmissionStatus | null;
  /** Their Travel time in minutes, null when not set. */
  travelMinutes: number | null;
  /** The kind of each Group and Club they belong to. */
  groupKinds: readonly GroupKind[];
  /** A Student account is linked to them. */
  hasAccount: boolean;
  /** Their outside-paused switch. */
  outsidePaused: boolean;
  /** Their Uni plan is out of date (`isOutOfDate`). */
  uniPlanOutOfDate: boolean;
};

/**
 * The flags of one Student; none for an inactive Student, who doesn't affect the board. An empty
 * Uni plan counts as missing unless the latest submission was confirmed, as My week reads it (a
 * confirmed empty submission means "no uni classes"). Clubs never count as a Group.
 */
export function needsAttention(s: AttentionStudent): Set<AttentionFlag> {
  const flags = new Set<AttentionFlag>();
  if (!s.isActive) return flags;
  if (s.uniEntries === 0 && s.latestSubmission !== "confirmed") flags.add("noUniPlan");
  if (s.travelMinutes === null) flags.add("noTravelTime");
  if (!s.groupKinds.includes("group")) flags.add("noGroup");
  if (!s.hasAccount) flags.add("noAccount");
  if (s.outsidePaused) flags.add("paused");
  if (s.uniPlanOutOfDate) flags.add("outOfDate");
  return flags;
}

/**
 * Whether a Uni plan is out of date (docs/CONTEXT.md): "Uni plans expected from" is set and the
 * plan last changed before the start of that day in facility time, or never. With no date set,
 * nothing is. A flag only: the resolution rule ignores it.
 *
 * @param expectedFrom The app setting, as "YYYY-MM-DD"; null when not set.
 * @param lastChanged When the plan last changed (an ISO timestamp); null for never.
 */
export function isOutOfDate(expectedFrom: string | null, lastChanged: string | null): boolean {
  if (expectedFrom === null) return false;
  // Both are facility-local "YYYY-MM-DD", so they compare as strings.
  return lastChanged === null || localDayKey(lastChanged) < expectedFrom;
}

/** How many of the given flag sets have each flag. */
export function countAttention(all: Iterable<ReadonlySet<AttentionFlag>>): Record<AttentionFlag, number> {
  const counts = Object.fromEntries(ATTENTION_FLAGS.map((f) => [f, 0])) as Record<AttentionFlag, number>;
  for (const flags of all) for (const f of flags) counts[f]++;
  return counts;
}

/** The flag in the URL's `attention`, or null for none (or anything that isn't one flag). */
export function attentionFilter(value: string | string[] | undefined): AttentionFlag | null {
  return (ATTENTION_FLAGS as readonly string[]).includes(value as string) ? (value as AttentionFlag) : null;
}
