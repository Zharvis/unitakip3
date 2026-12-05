// The readings behind Schedules' kinds of Needs attention (docs/CONTEXT.md): whether a Student has
// no Uni plan on file and whether their Uni plan is out of date. The flags themselves are in
// schedule-flags.ts; the roster's (No Group, No Student account) are the Core's, lib/roster-attention.ts.
import type { Database } from "@/lib/database.types";
import { localDayKey } from "@/lib/time";

type SubmissionStatus = Database["public"]["Enums"]["uni_plan_submission_status"];

/**
 * Whether a Student has no Uni plan on file (the "No Uni plan" flag, and what My week asks them
 * to send): it is empty and their latest submission wasn't confirmed, since a confirmed empty
 * submission means "no uni classes". Not the board's `uniPlan.missing()`, which reads an empty plan
 * that isn't paused as unknown whereabouts.
 */
export function lacksUniPlan(uniEntries: number, latestSubmission: SubmissionStatus | null): boolean {
  return uniEntries === 0 && latestSubmission !== "confirmed";
}

/**
 * Whether a Uni plan is out of date (docs/CONTEXT.md): "Uni plans expected from" is set and the
 * plan last changed before the start of that day in facility time, or never. With no date set,
 * nothing is, and an inactive Student's never is. A flag only: the resolution rule ignores it.
 * Read through modules/schedules/uni-plan.ts (`outOfDate`, `outOfDateAll`).
 *
 * @param expectedFrom The app setting, as "YYYY-MM-DD"; null when not set.
 * @param lastChanged When the plan last changed (an ISO timestamp); null for never.
 * @param isActive Whether the Student is active.
 */
export function isOutOfDate(expectedFrom: string | null, lastChanged: string | null, isActive: boolean): boolean {
  if (expectedFrom === null || !isActive) return false;
  // Both are facility-local "YYYY-MM-DD", so they compare as strings.
  return lastChanged === null || localDayKey(lastChanged) < expectedFrom;
}
