// The entries of a Uni plan submission, as the student's editor sends them to the server
// (a JSON array in the `entries` form field). They follow the same rules as the staff Uni plan
// editor (lib/action.ts: timeRange, weekdays); submit_uni_plan() checks them again.

import { UserError } from "@/lib/action";
import { normalizeTime } from "@/lib/time";

export type SubmissionEntry = { weekday: number; start_time: string; end_time: string; title: string | null };

/** Same limit as submit_uni_plan(). */
export const MAX_SUBMISSION_ENTRIES = 100;

/** Longest reason staff can give when rejecting a submission (as in reject_uni_plan_submission()). */
export const MAX_REASON_LENGTH = 500;

/** Badge tone for each submission status. */
export const STATUS_TONE = { pending: "amber", confirmed: "blue", rejected: "red", withdrawn: "slate" } as const;

/** Parses and validates the `entries` JSON. Throws a UserError for anything the editor can't produce. */
export function parseSubmissionEntries(json: string): SubmissionEntry[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new UserError("errors.invalidPlan");
  }
  if (!Array.isArray(raw)) throw new UserError("errors.invalidPlan");
  if (raw.length > MAX_SUBMISSION_ENTRIES) throw new UserError("errors.tooManyEntries", { max: MAX_SUBMISSION_ENTRIES });

  return raw.map((e): SubmissionEntry => {
    if (typeof e !== "object" || e === null) throw new UserError("errors.invalidPlan");
    const { weekday, start_time, end_time, title } = e as Record<string, unknown>;
    if (!Number.isInteger(weekday) || (weekday as number) < 1 || (weekday as number) > 7) {
      throw new UserError("errors.pickWeekday");
    }
    const start = typeof start_time === "string" ? normalizeTime(start_time) : null;
    const end = typeof end_time === "string" ? normalizeTime(end_time) : null;
    if (!start || !end) throw new UserError("errors.invalidTimes");
    if (start >= end) throw new UserError("errors.endAfterStart");
    if (title !== null && title !== undefined && typeof title !== "string") throw new UserError("errors.invalidPlan");
    return { weekday: weekday as number, start_time: start, end_time: end, title: title?.trim() || null };
  });
}
