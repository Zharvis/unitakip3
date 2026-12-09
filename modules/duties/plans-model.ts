// Core, client-safe Duty plan types, validation, and lightweight formatting shared by server DAL,
// Server Actions, Server Components, and the Duties workspace projection module.
import { UserError } from "@/lib/action";
import { localToDate } from "@/lib/time";
import type { DutyType } from "./duty-types-validation";

export const DUTY_PLAN_TITLE_MAX = 120;

export type DutyPlanStatus = "draft" | "active" | "archived";

export type DutyPlanMeta = {
  id: number;
  status: DutyPlanStatus;
  title: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  publishedByName: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DutyPlanStudent = {
  id: number;
  firstName: string;
  lastName: string;
  isActive: boolean;
  groupIds: readonly number[];
};

export type DutyAssignment = {
  dutyTypeId: number;
  studentId: number;
};

export type PublishedRound = {
  roundNumber: number;
  plan: DutyPlanMeta;
  assignments: readonly DutyAssignment[];
};

export type DraftRoundColumn = {
  plan: DutyPlanMeta;
  assignments: readonly DutyAssignment[];
};

export type ChangedStudent = {
  studentId: number;
  dutyTypeIds: readonly number[];
  dutyNames: readonly string[];
  previousDutyTypeIds: readonly number[];
  previousDutyNames: readonly string[];
};

type RawChangedStudent = {
  student_id?: unknown;
  duty_type_ids?: unknown;
  duty_names?: unknown;
  previous_duty_type_ids?: unknown;
  previous_duty_names?: unknown;
};

const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.map(Number) : []);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/**
 * Maps the `changed_students` array a Duty plan write function returns (built by the SQL helpers
 * `duty_plan_student_changes` / `duty_changes_for_active_students`) to `ChangedStudent` rows, ready
 * for `notifyAffectedDutyStudents`. Extra keys (added/removed Duty types) are ignored.
 */
export function parseChangedStudents(raw: unknown): ChangedStudent[] {
  if (!Array.isArray(raw)) return [];
  return (raw as RawChangedStudent[]).map((row) => ({
    studentId: Number(row.student_id),
    dutyTypeIds: numbers(row.duty_type_ids),
    dutyNames: strings(row.duty_names),
    previousDutyTypeIds: numbers(row.previous_duty_type_ids),
    previousDutyNames: strings(row.previous_duty_names),
  }));
}

/**
 * The part of a plan's assignments that may be copied into a new plan (a draft or a past round):
 * only assignments of active Students (among `students`) to active Duty types (among `dutyTypes`).
 */
export function assignableCopy(
  assignments: readonly DutyAssignment[],
  students: readonly Pick<DutyPlanStudent, "id" | "isActive">[],
  dutyTypes: readonly Pick<DutyType, "id" | "retiredAt">[],
): DutyAssignment[] {
  const activeStudents = new Set(students.filter((s) => s.isActive).map((s) => s.id));
  const activeTypes = new Set(dutyTypes.filter((d) => d.retiredAt === null).map((d) => d.id));
  return assignments
    .filter((a) => activeStudents.has(a.studentId) && activeTypes.has(a.dutyTypeId))
    .map(({ studentId, dutyTypeId }) => ({ studentId, dutyTypeId }));
}

/**
 * What the plan editor (recording a past round, editing a published plan) saves: the optional
 * title, the facility-local publish day ("YYYY-MM-DD") and time ("HH:mm"), and the full
 * assignment set.
 */
export type PlanEditorValues = {
  title: string | null;
  day: string;
  time: string;
  assignments: DutyAssignment[];
};

/** Default time of day for a past round's publish time, in facility time. */
export const PAST_ROUND_DEFAULT_TIME = "12:00";

/**
 * A past round's publish time as an ISO instant, from a facility-local (`Europe/Berlin`) calendar
 * day (`YYYY-MM-DD`) and time of day (`HH:mm`, default 12:00).
 */
export function pastRoundPublishedAt(day: string, time: string = PAST_ROUND_DEFAULT_TIME): string {
  return localToDate(`${day}T${time}`).toISOString();
}

export type PublishDutyPlanResult = {
  planId: number;
  archivedPlanId: number | null;
  changedStudents: readonly ChangedStudent[];
};

export type ArchivedDutyPlanSummary = {
  plan: DutyPlanMeta;
  roundNumber: number;
  coveredDutyTypeCount: number;
  assignedStudentCount: number;
  assignedActiveStudentCount: number;
};

export type FairnessWindow = "last10" | "last20" | "all";

export const DEFAULT_FAIRNESS_WINDOW: FairnessWindow = "last10";

export function isFairnessWindow(value: unknown): value is FairnessWindow {
  return value === "last10" || value === "last20" || value === "all";
}

/**
 * Normalises and validates an optional Duty plan title (up to 120 trimmed characters; empty
 * or whitespace-only becomes null).
 */
export function validatePlanTitle(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.replace(/\r\n?/g, "\n").trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > DUTY_PLAN_TITLE_MAX) {
    throw new UserError("duties.errors.planTitleTooLong", { max: DUTY_PLAN_TITLE_MAX });
  }
  return trimmed;
}

/**
 * Formats a published round's display title: `<title> (#N)` when titled, `#N · <publish date>`
 * when untitled, or `#N` if neither is present.
 */
export function formatRoundTitle(
  plan: Pick<DutyPlanMeta, "title" | "publishedAt">,
  roundNumber: number,
  formatDate: (iso: string) => string,
  formatNumber: (n: number) => string = String,
): string {
  const num = `#${formatNumber(roundNumber)}`;
  const trimmed = plan.title?.trim() ?? "";
  if (trimmed.length > 0) {
    return `${trimmed} (${num})`;
  }
  if (plan.publishedAt) {
    return `${num} · ${formatDate(plan.publishedAt)}`;
  }
  return num;
}
