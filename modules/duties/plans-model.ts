// Pure, client-safe types, validation, grouping, filtering, and publish preview helpers for
// Duty plans (Spec #134, Ticket #136).
import { UserError } from "@/lib/action";
import { activeDutyTypes, type DutyType } from "./duty-types-validation";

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

export type DutyGroupRow = {
  dutyType: DutyType;
  assignees: DutyPlanStudent[];
  activeAssigneeCount: number;
  inactiveAssigneeCount: number;
  /** True when zero active Students are assigned (even if an inactive Student remains). */
  isUnassigned: boolean;
};

export type StudentDutyRow = {
  student: DutyPlanStudent;
  duties: DutyType[];
  dutyCount: number;
};

export type StudentDutyFilter = {
  groupId: number | null;
  search: string;
  unassignedOnly: boolean;
};

export type InactiveDraftAssignment = {
  dutyType: DutyType;
  student: DutyPlanStudent;
};

export type DraftPublishSummary = {
  updatedStudentCount: number;
  clearedStudentCount: number;
  changedStudentCount: number;
  unassignedDutyTypes: DutyType[];
  inactiveAssignments: InactiveDraftAssignment[];
  canPublish: boolean;
};

export type ArchivedDutyPlanSummary = {
  plan: DutyPlanMeta;
  coveredDutyTypeCount: number;
  assignedStudentCount: number;
  assignedActiveStudentCount: number;
};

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
 * Groups assignments by active (non-retired) Duty type in canonical display order, sorting each
 * Duty's assignees with `compareNames`.
 */
export function groupByDuty(
  dutyTypes: readonly DutyType[],
  assignments: readonly DutyAssignment[],
  studentsById: ReadonlyMap<number, DutyPlanStudent>,
  compareNames: (a: DutyPlanStudent, b: DutyPlanStudent) => number,
): DutyGroupRow[] {
  const byType = new Map<number, DutyPlanStudent[]>();
  for (const a of assignments) {
    const student = studentsById.get(a.studentId);
    if (!student) continue;
    let list = byType.get(a.dutyTypeId);
    if (!list) {
      list = [];
      byType.set(a.dutyTypeId, list);
    }
    list.push(student);
  }

  return activeDutyTypes(dutyTypes).map((dutyType) => {
    const assignees = [...(byType.get(dutyType.id) ?? [])].sort(compareNames);
    let activeAssigneeCount = 0;
    let inactiveAssigneeCount = 0;
    for (const s of assignees) {
      if (s.isActive) activeAssigneeCount += 1;
      else inactiveAssigneeCount += 1;
    }
    return {
      dutyType,
      assignees,
      activeAssigneeCount,
      inactiveAssigneeCount,
      isUnassigned: activeAssigneeCount === 0,
    };
  });
}

/**
 * Lists active Students sorted via `compareNames`, each paired with their assigned Duty types in
 * canonical display order.
 */
export function groupByStudent(
  activeStudents: readonly DutyPlanStudent[],
  dutyTypes: readonly DutyType[],
  assignments: readonly DutyAssignment[],
  compareNames: (a: DutyPlanStudent, b: DutyPlanStudent) => number,
): StudentDutyRow[] {
  const orderIndex = new Map(dutyTypes.map((d, i) => [d.id, i]));
  const dutyById = new Map(dutyTypes.map((d) => [d.id, d]));
  const dutiesByStudent = new Map<number, DutyType[]>();

  for (const a of assignments) {
    const duty = dutyById.get(a.dutyTypeId);
    if (!duty) continue;
    let list = dutiesByStudent.get(a.studentId);
    if (!list) {
      list = [];
      dutiesByStudent.set(a.studentId, list);
    }
    list.push(duty);
  }

  return [...activeStudents]
    .filter((s) => s.isActive)
    .sort(compareNames)
    .map((student) => {
      const duties = [...(dutiesByStudent.get(student.id) ?? [])].sort(
        (a, b) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0),
      );
      return { student, duties, dutyCount: duties.length };
    });
}

/** Filters Student rows by Group/Club membership, case-insensitive name search, and unassigned toggle. */
export function filterStudentRows(
  rows: readonly StudentDutyRow[],
  filter: StudentDutyFilter,
  formatFullName: (s: DutyPlanStudent) => string,
  locale: string,
): StudentDutyRow[] {
  const needle = filter.search.trim().toLocaleLowerCase(locale);
  return rows.filter((row) => {
    if (filter.groupId !== null && !row.student.groupIds.includes(filter.groupId)) return false;
    if (filter.unassignedOnly && row.dutyCount > 0) return false;
    if (needle.length > 0) {
      const haystack = formatFullName(row.student).toLocaleLowerCase(locale);
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });
}

const sortedKey = (ids: readonly number[] | undefined) =>
  ids && ids.length > 0 ? [...ids].sort((a, b) => a - b).join(",") : "";

/**
 * Summarises what publishing the current draft will change, matching `publish_duty_plan_draft()`:
 * counts active Students whose Duty set changes (updated vs cleared), flags any active Duty types
 * left unassigned (non-blocking warning), and detects any inactive Students still in the draft
 * (blocking Publish until removed).
 */
export function summarizeDraftPublish({
  dutyTypes,
  activeAssignments,
  draftAssignments,
  studentsById,
}: {
  dutyTypes: readonly DutyType[];
  activeAssignments: readonly DutyAssignment[];
  draftAssignments: readonly DutyAssignment[];
  studentsById: ReadonlyMap<number, DutyPlanStudent>;
}): DraftPublishSummary {
  const activeTypes = activeDutyTypes(dutyTypes);
  const typeById = new Map(dutyTypes.map((d) => [d.id, d]));

  const inactiveAssignments: InactiveDraftAssignment[] = [];
  const activeCoveredTypeIds = new Set<number>();
  const draftByStudent = new Map<number, number[]>();

  for (const a of draftAssignments) {
    const student = studentsById.get(a.studentId);
    const dutyType = typeById.get(a.dutyTypeId);
    if (student && !student.isActive && dutyType) {
      inactiveAssignments.push({ dutyType, student });
      continue;
    }
    if (student?.isActive) {
      activeCoveredTypeIds.add(a.dutyTypeId);
      let list = draftByStudent.get(a.studentId);
      if (!list) {
        list = [];
        draftByStudent.set(a.studentId, list);
      }
      list.push(a.dutyTypeId);
    }
  }

  const prevByStudent = new Map<number, number[]>();
  for (const a of activeAssignments) {
    const student = studentsById.get(a.studentId);
    if (!student?.isActive) continue;
    let list = prevByStudent.get(a.studentId);
    if (!list) {
      list = [];
      prevByStudent.set(a.studentId, list);
    }
    list.push(a.dutyTypeId);
  }

  let updatedStudentCount = 0;
  let clearedStudentCount = 0;

  for (const student of studentsById.values()) {
    if (!student.isActive) continue;
    const prev = prevByStudent.get(student.id) ?? [];
    const next = draftByStudent.get(student.id) ?? [];
    if (sortedKey(prev) === sortedKey(next)) continue;
    if (next.length > 0) updatedStudentCount += 1;
    else clearedStudentCount += 1;
  }

  const unassignedDutyTypes = activeTypes.filter((d) => !activeCoveredTypeIds.has(d.id));

  return {
    updatedStudentCount,
    clearedStudentCount,
    changedStudentCount: updatedStudentCount + clearedStudentCount,
    unassignedDutyTypes,
    inactiveAssignments,
    canPublish: inactiveAssignments.length === 0,
  };
}

/**
 * Groups an archived Duty plan's assignments by Duty type in canonical order, keeping retired Duty
 * types and now-inactive Students intact while omitting Duty types that have zero assignments in
 * that historical plan.
 */
export function groupArchivedByDuty(
  dutyTypes: readonly DutyType[],
  assignments: readonly DutyAssignment[],
  studentsById: ReadonlyMap<number, DutyPlanStudent>,
  compareNames: (a: DutyPlanStudent, b: DutyPlanStudent) => number,
): DutyGroupRow[] {
  const byType = new Map<number, DutyPlanStudent[]>();
  for (const a of assignments) {
    const student = studentsById.get(a.studentId);
    if (!student) continue;
    let list = byType.get(a.dutyTypeId);
    if (!list) {
      list = [];
      byType.set(a.dutyTypeId, list);
    }
    list.push(student);
  }

  const rows: DutyGroupRow[] = [];
  for (const dutyType of dutyTypes) {
    const raw = byType.get(dutyType.id);
    if (!raw || raw.length === 0) continue;
    const assignees = [...raw].sort(compareNames);
    let activeAssigneeCount = 0;
    let inactiveAssigneeCount = 0;
    for (const s of assignees) {
      if (s.isActive) activeAssigneeCount += 1;
      else inactiveAssigneeCount += 1;
    }
    rows.push({
      dutyType,
      assignees,
      activeAssigneeCount,
      inactiveAssigneeCount,
      isUnassigned: activeAssigneeCount === 0,
    });
  }
  return rows;
}

/**
 * Lists every Student assigned in an archived Duty plan (including Students who have since become
 * inactive) sorted via `compareNames`, paired with their assigned Duty types (including retired
 * ones) in canonical display order.
 */
export function groupArchivedByStudent(
  dutyTypes: readonly DutyType[],
  assignments: readonly DutyAssignment[],
  studentsById: ReadonlyMap<number, DutyPlanStudent>,
  compareNames: (a: DutyPlanStudent, b: DutyPlanStudent) => number,
): StudentDutyRow[] {
  const orderIndex = new Map(dutyTypes.map((d, i) => [d.id, i]));
  const dutyById = new Map(dutyTypes.map((d) => [d.id, d]));
  const dutiesByStudent = new Map<number, DutyType[]>();

  for (const a of assignments) {
    const duty = dutyById.get(a.dutyTypeId);
    if (!duty || !studentsById.has(a.studentId)) continue;
    let list = dutiesByStudent.get(a.studentId);
    if (!list) {
      list = [];
      dutiesByStudent.set(a.studentId, list);
    }
    list.push(duty);
  }

  const assignedStudents: DutyPlanStudent[] = [];
  for (const studentId of dutiesByStudent.keys()) {
    const student = studentsById.get(studentId);
    if (student) assignedStudents.push(student);
  }

  return assignedStudents.sort(compareNames).map((student) => {
    const duties = [...(dutiesByStudent.get(student.id) ?? [])].sort(
      (a, b) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0),
    );
    return { student, duties, dutyCount: duties.length };
  });
}

/** Summarises an archived plan's distinct covered Duty types and total vs currently active Students. */
export function summarizeArchivedPlan(
  plan: DutyPlanMeta,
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
    coveredDutyTypeCount: dutyTypeIds.size,
    assignedStudentCount: studentIds.size,
    assignedActiveStudentCount: activeAssignedIds.size,
  };
}
