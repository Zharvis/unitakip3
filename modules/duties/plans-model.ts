// Core, client-safe Duty plan types, validation, and lightweight formatting shared by server DAL,
// Server Actions, Server Components, and the Duties workspace projection module.
import { UserError } from "@/lib/action";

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

/** Summarises an archived plan's distinct covered Duty types and total vs currently active Students. */
export function summarizeArchivedPlan(
  plan: DutyPlanMeta,
  roundNumber: number,
  assignments: readonly DutyAssignment[],
  activeStudentIds: ReadonlySet<number>,
): ArchivedDutyPlanSummary {
  const dutyTypeIds = new Set<number>();
  const studentIds = new Set<number>();
  const activeAssignedIds = new Set<number>();

  for (const a of assignments) {
    dutyTypeIds.add(a.dutyTypeId);
    studentIds.add(a.studentId);
    if (activeStudentIds.has(a.studentId)) {
      activeAssignedIds.add(a.studentId);
    }
  }

  return {
    plan,
    roundNumber,
    coveredDutyTypeCount: dutyTypeIds.size,
    assignedStudentCount: studentIds.size,
    assignedActiveStudentCount: activeAssignedIds.size,
  };
}
