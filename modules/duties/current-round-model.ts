// Pure, client-safe Current Round readout view-model & plain-text formatter (Spec #147, Ticket #150).
import { groupByDutyArea, type DutyType } from "./duty-types-validation";
import type { DutyAssignment, DutyPlanMeta, DutyPlanStudent } from "./plans-model";
import {
  formatRoundTitle,
  matchesDutiesFilter,
  type DutiesFilter,
  type PublishedRound,
} from "./spreadsheet-model";

export type CurrentRoundSubView = "byStudent" | "byDuty";

export type CurrentRoundSource = {
  kind: "active" | "archived" | "draft";
  plan: DutyPlanMeta;
  roundNumber: number | null;
  assignments: readonly DutyAssignment[];
};

/** Adapts a `PublishedRound` into the universal `CurrentRoundSource` shape. */
export function publishedRoundToSource(round: PublishedRound): CurrentRoundSource {
  return {
    kind: round.plan.status === "active" ? "active" : "archived",
    plan: round.plan,
    roundNumber: round.roundNumber,
    assignments: round.assignments,
  };
}

/**
 * Formats the heading for any round shown in the Current Round readout:
 * - Published rounds reuse `formatRoundTitle` (`<title> (#N)` or `#N · <date>`).
 * - Draft previews use the trimmed custom title when present, falling back to `draftFallbackLabel`.
 */
export function formatCurrentRoundHeading(
  round: Pick<CurrentRoundSource, "kind" | "plan" | "roundNumber">,
  formatDate: (iso: string) => string,
  draftFallbackLabel: string,
  formatNumber: (n: number) => string = String,
): string {
  if (round.kind === "draft" || round.roundNumber === null) {
    const trimmed = round.plan.title?.trim() ?? "";
    return trimmed.length > 0 ? trimmed : draftFallbackLabel;
  }
  return formatRoundTitle(round.plan, round.roundNumber, formatDate, formatNumber);
}

export type CurrentRoundInput = {
  round: CurrentRoundSource;
  /**
   * Optional assignment set used to evaluate `filter.unassignedOnly` (defaults to `round.assignments`).
   * On `/duties`, pass the active round's assignments so "Unassigned only" stays consistent across
   * Round Matrix, Fairness Tally, and Current Round even when inspecting a historical round.
   */
  unassignedTargetAssignments?: readonly DutyAssignment[];
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  filter: DutiesFilter;
  compareNames: (a: DutyPlanStudent, b: DutyPlanStudent) => number;
  formatFullName: (s: DutyPlanStudent) => string;
  locale: string;
};

export type CurrentRoundStudentRow = {
  rowNumber: number;
  student: DutyPlanStudent;
  /** True when the Student is inactive and still assigned in this round. */
  isFlaggedInactive: boolean;
  duties: readonly DutyType[];
  isEmpty: boolean;
};

export type CurrentRoundStudentModel = {
  rows: readonly CurrentRoundStudentRow[];
  /** Total eligible Students before Group/Club, search, and Unassigned-only filters. */
  totalEligibleCount: number;
  activeStudentCount: number;
  assignedCount: number;
  unassignedCount: number;
};

/**
 * Projects any round (`active`, `archived`, or `draft`) into the **By Student** readout
 * (`Nr. | Student | Code + Full Duty name`, `-` when unassigned):
 * - Keeps active Students plus any inactive Students assigned in this round (flagged), and
 *   includes unassigned inactive Students when `filter.showInactive` is enabled.
 * - Applies the shared Group/Club, locale-aware name search, and Unassigned-only filters.
 */
export function buildCurrentRoundByStudent(input: CurrentRoundInput): CurrentRoundStudentModel {
  const {
    round,
    unassignedTargetAssignments,
    dutyTypes,
    students,
    filter,
    compareNames,
    formatFullName,
    locale,
  } = input;

  const orderIndex = new Map(dutyTypes.map((d, idx) => [d.id, idx]));
  const dutyById = new Map(dutyTypes.map((d) => [d.id, d]));
  const dutiesByStudent = new Map<number, DutyType[]>();

  for (const a of round.assignments) {
    const duty = dutyById.get(a.dutyTypeId);
    if (!duty) continue;
    let list = dutiesByStudent.get(a.studentId);
    if (!list) {
      list = [];
      dutiesByStudent.set(a.studentId, list);
    }
    list.push(duty);
  }
  for (const list of dutiesByStudent.values()) {
    list.sort((a, b) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0));
  }

  let activeStudentCount = 0;
  const eligible: { student: DutyPlanStudent; duties: DutyType[]; isFlaggedInactive: boolean }[] = [];

  for (const student of students) {
    const duties = dutiesByStudent.get(student.id) ?? [];
    if (student.isActive) {
      activeStudentCount += 1;
      eligible.push({ student, duties, isFlaggedInactive: false });
      continue;
    }
    if (duties.length > 0) {
      eligible.push({ student, duties, isFlaggedInactive: true });
    } else if (filter.showInactive) {
      eligible.push({ student, duties, isFlaggedInactive: false });
    }
  }

  const targetAssignments = unassignedTargetAssignments ?? round.assignments;
  const targetAssignedStudentIds = new Set(targetAssignments.map((a) => a.studentId));

  const filtered = eligible
    .filter(({ student }) =>
      matchesDutiesFilter(
        student,
        filter,
        !targetAssignedStudentIds.has(student.id),
        formatFullName,
        locale,
      ),
    )
    .sort((a, b) => compareNames(a.student, b.student));

  let assignedCount = 0;
  let unassignedCount = 0;

  const rows: CurrentRoundStudentRow[] = filtered.map(({ student, duties, isFlaggedInactive }, idx) => {
    const isEmpty = duties.length === 0;
    if (isEmpty) unassignedCount += 1;
    else assignedCount += 1;
    return {
      rowNumber: idx + 1,
      student,
      isFlaggedInactive,
      duties,
      isEmpty,
    };
  });

  return {
    rows,
    totalEligibleCount: eligible.length,
    activeStudentCount,
    assignedCount,
    unassignedCount,
  };
}

export type CurrentRoundDutyRow = {
  dutyType: DutyType;
  isRetired: boolean;
  assignees: readonly DutyPlanStudent[];
  activeAssigneeCount: number;
  inactiveAssigneeCount: number;
  /** True when zero active Students are assigned to this Duty type in this round. */
  isUnassigned: boolean;
};

export type CurrentRoundDutyModel = {
  rows: readonly CurrentRoundDutyRow[];
  /** Total included Duty types (active + referenced retired) before shared filters. */
  totalDutyCount: number;
  coveredCount: number;
  unassignedCount: number;
};

/**
 * Projects any round (`active`, `archived`, or `draft`) into the **By Duty** readout:
 * - Lists every active Duty type plus any retired Duty type referenced by the round in canonical
 *   order, omitting unused retired Duty types.
 * - Respects the shared Group/Club, locale-aware Student name search, and Unassigned-only filters.
 */
export function buildCurrentRoundByDuty(input: CurrentRoundInput): CurrentRoundDutyModel {
  const {
    round,
    unassignedTargetAssignments,
    dutyTypes,
    students,
    filter,
    compareNames,
    formatFullName,
    locale,
  } = input;

  const studentsById = new Map(students.map((s) => [s.id, s]));
  const assigneesByDuty = new Map<number, DutyPlanStudent[]>();

  for (const a of round.assignments) {
    const student = studentsById.get(a.studentId);
    if (!student) continue;
    let list = assigneesByDuty.get(a.dutyTypeId);
    if (!list) {
      list = [];
      assigneesByDuty.set(a.dutyTypeId, list);
    }
    list.push(student);
  }

  const targetActiveCountsByDuty = unassignedTargetAssignments
    ? new Map<number, number>()
    : null;
  if (targetActiveCountsByDuty && unassignedTargetAssignments) {
    for (const a of unassignedTargetAssignments) {
      const student = studentsById.get(a.studentId);
      if (!student?.isActive) continue;
      targetActiveCountsByDuty.set(
        a.dutyTypeId,
        (targetActiveCountsByDuty.get(a.dutyTypeId) ?? 0) + 1,
      );
    }
  }

  const hasStudentFilter = filter.groupId !== null || filter.search.trim().length > 0;
  let totalDutyCount = 0;
  let coveredCount = 0;
  let unassignedCount = 0;
  const rows: CurrentRoundDutyRow[] = [];

  for (const dutyType of dutyTypes) {
    const rawAssignees = assigneesByDuty.get(dutyType.id) ?? [];
    const isRetired = dutyType.retiredAt !== null;
    if (isRetired && rawAssignees.length === 0) continue;

    totalDutyCount += 1;

    let totalActiveCount = 0;
    for (const s of rawAssignees) {
      if (s.isActive) totalActiveCount += 1;
    }
    const isUnassigned = totalActiveCount === 0;
    const isUnassignedInTarget = targetActiveCountsByDuty
      ? !isRetired && (targetActiveCountsByDuty.get(dutyType.id) ?? 0) === 0
      : isUnassigned;

    const visibleAssignees = (
      hasStudentFilter
        ? rawAssignees.filter((s) =>
            matchesDutiesFilter(
              s,
              { groupId: filter.groupId, search: filter.search, unassignedOnly: false },
              false,
              formatFullName,
              locale,
            ),
          )
        : rawAssignees
    )
      .slice()
      .sort(compareNames);

    if (filter.unassignedOnly) {
      if (!isUnassignedInTarget) continue;
      if (hasStudentFilter && visibleAssignees.length === 0) continue;
    } else if (hasStudentFilter && visibleAssignees.length === 0) {
      continue;
    }

    let activeAssigneeCount = 0;
    let inactiveAssigneeCount = 0;
    for (const s of visibleAssignees) {
      if (s.isActive) activeAssigneeCount += 1;
      else inactiveAssigneeCount += 1;
    }

    if (isUnassigned) unassignedCount += 1;
    else coveredCount += 1;

    rows.push({
      dutyType,
      isRetired,
      assignees: visibleAssignees,
      activeAssigneeCount,
      inactiveAssigneeCount,
      isUnassigned,
    });
  }

  return {
    rows,
    totalDutyCount,
    coveredCount,
    unassignedCount,
  };
}

export type CurrentRoundTextLabels = {
  unassigned: string;
  inactive: string;
  retired: string;
  empty: string;
};

export type FormatCurrentRoundAsTextInput =
  | {
      view: "byStudent";
      heading: string;
      subtitle?: string | null;
      rows: readonly CurrentRoundStudentRow[];
      formatFullName: (s: DutyPlanStudent) => string;
      labels: CurrentRoundTextLabels;
    }
  | {
      view: "byDuty";
      heading: string;
      subtitle?: string | null;
      rows: readonly CurrentRoundDutyRow[];
      formatFullName: (s: DutyPlanStudent) => string;
      labels: CurrentRoundTextLabels;
    };

/**
 * Formats the currently displayed Current Round readout (`byStudent` or `byDuty`, respecting any
 * active filters) as clean, locale-aware plain text ready to paste into chat or Core Announcements.
 */
export function formatCurrentRoundAsText(input: FormatCurrentRoundAsTextInput): string {
  const { heading, subtitle, formatFullName, labels } = input;
  const headerLines: string[] = [heading.trim()];
  const trimmedSubtitle = subtitle?.trim() ?? "";
  if (trimmedSubtitle.length > 0) {
    headerLines.push(trimmedSubtitle);
  }

  const formatStudentLabel = (student: DutyPlanStudent) => {
    const base = formatFullName(student);
    return student.isActive ? base : `${base} (${labels.inactive})`;
  };

  const formatDutyLabel = (duty: DutyType) => {
    const base = `[${duty.code}] ${duty.name}`;
    return duty.retiredAt !== null ? `${base} (${labels.retired})` : base;
  };

  let bodyLines: string[];
  if (input.rows.length === 0) {
    bodyLines = [labels.empty];
  } else if (input.view === "byStudent") {
    bodyLines = input.rows.map((row) => {
      const dutiesText =
        row.duties.length === 0 ? "-" : row.duties.map(formatDutyLabel).join(", ");
      return `${row.rowNumber}. ${formatStudentLabel(row.student)} — ${dutiesText}`;
    });
  } else {
    const formatRow = (row: CurrentRoundDutyRow) => {
      const assigneesText =
        row.assignees.length === 0
          ? labels.unassigned
          : row.assignees.map(formatStudentLabel).join(", ");
      return `${formatDutyLabel(row.dutyType)}: ${assigneesText}`;
    };

    const grouped = groupByDutyArea(input.rows, (row) => row.dutyType);
    if (!grouped.showHeaders) {
      bodyLines = input.rows.map(formatRow);
    } else {
      bodyLines = [];
      grouped.groups.forEach((group, idx) => {
        if (idx > 0) bodyLines.push("");
        bodyLines.push(group.areaName);
        for (const row of group.items) {
          bodyLines.push(formatRow(row));
        }
      });
    }
  }

  return [...headerLines, "", ...bodyLines].join("\n");
}
