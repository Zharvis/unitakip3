// Pure, client-safe spreadsheet view-models for Staff Duties (Spec #147, Ticket #149).
import { zonedParts } from "@/lib/time";
import { compareDutyOrder } from "./duty-order";
import { activeDutyTypes, type DutyType } from "./duty-types-validation";
import type { DutyAssignment, DutyPlanMeta, DutyPlanStudent } from "./plans-model";

export const DEFAULT_RECENT_ROUNDS = 10;

export type RoundWindow = "recent" | "all";

export type PublishedRound = {
  roundNumber: number;
  plan: DutyPlanMeta;
  assignments: readonly DutyAssignment[];
};

export type DraftRoundColumn = {
  plan: DutyPlanMeta;
  assignments: readonly DutyAssignment[];
};

export type DutiesFilter = {
  groupId: number | null;
  search: string;
  unassignedOnly: boolean;
  showInactive?: boolean;
};

export type RoundMatrixColumn = {
  key: string;
  planId: number;
  kind: "archived" | "active" | "draft";
  roundNumber: number | null;
  roundLabel: string;
  shortDate: string;
  fullTitle: string;
  customTitle: string | null;
  publishedAt: string | null;
  publishedByName: string | null;
};

export type RoundMatrixCellDuty = {
  dutyTypeId: number;
  code: string;
  name: string;
  isRetired: boolean;
};

export type RoundMatrixCell = {
  columnKey: string;
  planId: number;
  duties: readonly RoundMatrixCellDuty[];
  /** "-" when empty, "AB" for one, "AB, LO" for multiple. */
  displayText: string;
  isEmpty: boolean;
  hasRetired: boolean;
};

export type RoundMatrixRow = {
  rowNumber: number;
  student: DutyPlanStudent;
  /** True when the Student is inactive and still assigned on the active plan or open draft. */
  isFlaggedInactive: boolean;
  cells: readonly RoundMatrixCell[];
};

export type RoundMatrixGroup = {
  id: number;
  name: string;
  kind: "group" | "club";
  color?: string | null;
};

/** One Group's rows; `group` is null for the Students with no Group (or when not grouped). */
export type RoundMatrixSection = {
  group: RoundMatrixGroup | null;
  rows: readonly RoundMatrixRow[];
};

export type RoundMatrixModel = {
  columns: readonly RoundMatrixColumn[];
  /** All rows, in section order. */
  rows: readonly RoundMatrixRow[];
  /**
   * The rows split by Group when `groupBy` is given (Groups A–Z, then no Group; Clubs don't
   * count, as in `lib/group-sections.ts`), else one section with every row.
   */
  sections: readonly RoundMatrixSection[];
  totalPublishedRounds: number;
  visiblePublishedRounds: number;
  hiddenRoundCount: number;
  /** Total active Students before Group/search/unassigned filters. */
  activeStudentCount: number;
  /** Inactive Students not forced visible by active/draft assignments (toggleable via "Show inactive"). */
  hiddenInactiveCount: number;
};

export type RoundMatrixInput = {
  rounds: readonly PublishedRound[];
  draft?: DraftRoundColumn | null;
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  filter: DutiesFilter;
  window: RoundWindow;
  recentLimit?: number;
  compareNames: (a: DutyPlanStudent, b: DutyPlanStudent) => number;
  formatFullName: (s: DutyPlanStudent) => string;
  formatDate: (iso: string) => string;
  formatNumber?: (n: number) => string;
  dateFormat?: string;
  locale: string;
  /** Splits the rows into one section per Group (see `RoundMatrixModel.sections`). */
  groupBy?: {
    groups: readonly RoundMatrixGroup[];
    compare: (a: string, b: string) => number;
  };
};

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Formats an ISO timestamp as a compact facility-local day/month string (`DD.MM` or `MM/DD`
 * depending on `dateFormat` token order) for Round Matrix column headers.
 */
export function formatShortRoundDate(iso: string, dateFormat = "DD.MM.YYYY"): string {
  const { month, day } = zonedParts(iso);
  const mIndex = dateFormat.indexOf("M");
  const dIndex = dateFormat.indexOf("D");
  if (mIndex !== -1 && dIndex !== -1 && mIndex < dIndex) {
    const sep = dateFormat.includes("/") ? "/" : ".";
    return `${pad2(month)}${sep}${pad2(day)}`;
  }
  return `${pad2(day)}.${pad2(month)}`;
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

function selectPublishedRounds(
  rounds: readonly PublishedRound[],
  window: RoundWindow,
  recentLimit: number,
): readonly PublishedRound[] {
  if (window === "all" || rounds.length <= recentLimit) return rounds;
  const sliced = rounds.slice(-recentLimit);
  // Defensive guarantee: if an active round were ever outside the tail slice, keep it visible in order.
  const active = rounds.find((r) => r.plan.status === "active");
  if (active && !sliced.some((r) => r.plan.id === active.plan.id)) {
    return rounds.filter(
      (r) => r.plan.id === active.plan.id || sliced.some((s) => s.plan.id === r.plan.id),
    );
  }
  return sliced;
}

/**
 * Shared filter predicate across Round Matrix, Fairness Tally, and Current Round: matches a
 * Student against Group/Club membership, locale-aware name search, and "Unassigned only" against
 * the active (or draft) plan.
 */
export function matchesDutiesFilter(
  student: DutyPlanStudent,
  filter: Pick<DutiesFilter, "groupId" | "search" | "unassignedOnly">,
  isUnassignedInTarget: boolean,
  formatFullName: (s: DutyPlanStudent) => string,
  locale: string,
): boolean {
  if (filter.groupId !== null && !student.groupIds.includes(filter.groupId)) return false;
  if (filter.unassignedOnly && !isUnassignedInTarget) return false;
  const needle = filter.search.trim().toLocaleLowerCase(locale);
  if (needle.length > 0) {
    if (!formatFullName(student).toLocaleLowerCase(locale).includes(needle)) return false;
  }
  return true;
}

export type EligibleDutyStudent = {
  student: DutyPlanStudent;
  /** True when the Student is inactive and still assigned on the active plan or open draft. */
  isFlaggedInactive: boolean;
};

export type FilteredDutyStudents = {
  rows: readonly EligibleDutyStudent[];
  activeStudentCount: number;
  hiddenInactiveCount: number;
};

/**
 * Resolves the visible Student roster shared by Round Matrix and Fairness Tally:
 * - Always includes active Students and any inactive Students still assigned on the active plan or
 *   open draft (flagged red).
 * - Hides other historical inactive Students unless `filter.showInactive` is enabled.
 * - Applies the shared Group/Club, locale-aware search, and "Unassigned only" filter against the
 *   open draft (when present) or the active plan, sorted via `compareNames`.
 */
export function filterEligibleDutyStudents(input: {
  rounds: readonly PublishedRound[];
  draft?: DraftRoundColumn | null;
  students: readonly DutyPlanStudent[];
  filter: DutiesFilter;
  compareNames: (a: DutyPlanStudent, b: DutyPlanStudent) => number;
  formatFullName: (s: DutyPlanStudent) => string;
  locale: string;
}): FilteredDutyStudents {
  const { rounds, draft = null, students, filter, compareNames, formatFullName, locale } = input;
  const activeRound = rounds.find((r) => r.plan.status === "active") ?? null;
  const activeAssignedStudents = new Set((activeRound?.assignments ?? []).map((a) => a.studentId));
  const draftAssignedStudents = new Set((draft?.assignments ?? []).map((a) => a.studentId));
  const targetAssignedStudents = draft ? draftAssignedStudents : activeAssignedStudents;

  let activeStudentCount = 0;
  let hiddenInactiveCount = 0;
  const eligible: EligibleDutyStudent[] = [];

  for (const student of students) {
    if (student.isActive) {
      activeStudentCount += 1;
      eligible.push({ student, isFlaggedInactive: false });
      continue;
    }
    const isFlaggedInactive =
      activeAssignedStudents.has(student.id) || draftAssignedStudents.has(student.id);
    if (isFlaggedInactive) {
      eligible.push({ student, isFlaggedInactive: true });
    } else {
      hiddenInactiveCount += 1;
      if (filter.showInactive) {
        eligible.push({ student, isFlaggedInactive: false });
      }
    }
  }

  const rows = eligible
    .filter(({ student }) =>
      matchesDutiesFilter(
        student,
        filter,
        !targetAssignedStudents.has(student.id),
        formatFullName,
        locale,
      ),
    )
    .sort((a, b) => compareNames(a.student, b.student));

  return { rows, activeStudentCount, hiddenInactiveCount };
}

/**
 * Splits name-sorted rows by Group: Groups A–Z, then the Students with no Group, keeping each
 * section's name order. Empty sections are left out. Without `groupBy`, one section holds all.
 */
function sectionByGroup(
  rows: readonly EligibleDutyStudent[],
  groupBy: RoundMatrixInput["groupBy"],
): { group: RoundMatrixGroup | null; rows: EligibleDutyStudent[] }[] {
  if (!groupBy) return [{ group: null, rows: [...rows] }];
  const groups = groupBy.groups
    .filter((g) => g.kind === "group")
    .sort((a, b) => groupBy.compare(a.name, b.name));
  const groupIds = new Set(groups.map((g) => g.id));
  const groupOf = (row: EligibleDutyStudent) =>
    row.student.groupIds.find((id) => groupIds.has(id)) ?? null;
  return [
    ...groups.map((group) => ({ group, rows: rows.filter((r) => groupOf(r) === group.id) })),
    { group: null, rows: rows.filter((r) => groupOf(r) === null) },
  ].filter((s) => s.rows.length > 0);
}

/**
 * Builds the pure Round Matrix view-model: visible chronological columns (`recent` default 10 or
 * `all`, plus optional rightmost `draft` column), numbered Student rows, and formatted Duty cells.
 */
export function buildRoundMatrix(input: RoundMatrixInput): RoundMatrixModel {
  const {
    rounds,
    draft = null,
    dutyTypes,
    students,
    filter,
    window,
    recentLimit = DEFAULT_RECENT_ROUNDS,
    compareNames,
    formatFullName,
    formatDate,
    formatNumber = String,
    dateFormat = "DD.MM.YYYY",
    locale,
    groupBy,
  } = input;

  const visiblePublished = selectPublishedRounds(rounds, window, recentLimit);
  const columns: RoundMatrixColumn[] = visiblePublished.map((round) => ({
    key: `plan-${round.plan.id}`,
    planId: round.plan.id,
    kind: round.plan.status === "active" ? "active" : "archived",
    roundNumber: round.roundNumber,
    roundLabel: `#${formatNumber(round.roundNumber)}`,
    shortDate: round.plan.publishedAt ? formatShortRoundDate(round.plan.publishedAt, dateFormat) : "",
    fullTitle: formatRoundTitle(round.plan, round.roundNumber, formatDate, formatNumber),
    customTitle: round.plan.title?.trim() || null,
    publishedAt: round.plan.publishedAt,
    publishedByName: round.plan.publishedByName,
  }));

  if (draft) {
    columns.push({
      key: `plan-${draft.plan.id}`,
      planId: draft.plan.id,
      kind: "draft",
      roundNumber: null,
      roundLabel: "",
      shortDate: "",
      fullTitle: draft.plan.title?.trim() || "",
      customTitle: draft.plan.title?.trim() || null,
      publishedAt: null,
      publishedByName: null,
    });
  }

  const dutyById = new Map(dutyTypes.map((d) => [d.id, d]));

  // Map planId -> studentId -> DutyType[] (sorted canonically).
  const assignmentsByPlan = new Map<number, Map<number, DutyType[]>>();
  const indexPlanAssignments = (planId: number, assignments: readonly DutyAssignment[]) => {
    const byStudent = new Map<number, DutyType[]>();
    for (const a of assignments) {
      const duty = dutyById.get(a.dutyTypeId);
      if (!duty) continue;
      let list = byStudent.get(a.studentId);
      if (!list) {
        list = [];
        byStudent.set(a.studentId, list);
      }
      list.push(duty);
    }
    for (const list of byStudent.values()) {
      list.sort(compareDutyOrder);
    }
    assignmentsByPlan.set(planId, byStudent);
  };

  for (const round of visiblePublished) {
    indexPlanAssignments(round.plan.id, round.assignments);
  }
  if (draft) {
    indexPlanAssignments(draft.plan.id, draft.assignments);
  }

  const {
    rows: filtered,
    activeStudentCount,
    hiddenInactiveCount,
  } = filterEligibleDutyStudents({
    rounds,
    draft,
    students,
    filter,
    compareNames,
    formatFullName,
    locale,
  });

  const sectioned = sectionByGroup(filtered, groupBy);
  const rows: RoundMatrixRow[] = sectioned.flatMap((s) => s.rows).map(({ student, isFlaggedInactive }, idx) => ({
    rowNumber: idx + 1,
    student,
    isFlaggedInactive,
    cells: columns.map((col) => {
      const assigned = assignmentsByPlan.get(col.planId)?.get(student.id) ?? [];
      const duties: RoundMatrixCellDuty[] = assigned.map((d) => ({
        dutyTypeId: d.id,
        code: d.code,
        name: d.name,
        isRetired: d.retiredAt !== null,
      }));
      return {
        columnKey: col.key,
        planId: col.planId,
        duties,
        displayText: duties.length === 0 ? "-" : duties.map((d) => d.code).join(", "),
        isEmpty: duties.length === 0,
        hasRetired: duties.some((d) => d.isRetired),
      };
    }),
  }));

  let offset = 0;
  const sections: RoundMatrixSection[] = sectioned.map((s) => {
    const sectionRows = rows.slice(offset, offset + s.rows.length);
    offset += s.rows.length;
    return { group: s.group, rows: sectionRows };
  });

  return {
    columns,
    rows,
    sections,
    totalPublishedRounds: rounds.length,
    visiblePublishedRounds: visiblePublished.length,
    hiddenRoundCount: Math.max(0, rounds.length - visiblePublished.length),
    activeStudentCount,
    hiddenInactiveCount,
  };
}

export type CoverageRow = {
  dutyType: DutyType;
  /** Count of active Students assigned to this Duty type on the target plan. */
  activeCount: number;
  /** Count of inactive Students still assigned (0 on clean plans/drafts). */
  inactiveCount: number;
  /** True when zero active Students are assigned (`activeCount === 0`). */
  isUnassigned: boolean;
};

export type CoverageSummary = {
  rows: readonly CoverageRow[];
  totalDutyTypes: number;
  coveredCount: number;
  unassignedCount: number;
};

/**
 * Computes the Coverage (`Verteilung`) summary across active (non-retired) Duty types in canonical
 * order, counting live active-Student assignees per Duty type (omitting retired types and target
 * headcounts).
 */
export function buildCoverage(
  dutyTypes: readonly DutyType[],
  assignments: readonly DutyAssignment[],
  studentsById: ReadonlyMap<number, DutyPlanStudent>,
): CoverageSummary {
  const activeCounts = new Map<number, number>();
  const inactiveCounts = new Map<number, number>();

  for (const a of assignments) {
    const student = studentsById.get(a.studentId);
    if (!student) continue;
    if (student.isActive) {
      activeCounts.set(a.dutyTypeId, (activeCounts.get(a.dutyTypeId) ?? 0) + 1);
    } else {
      inactiveCounts.set(a.dutyTypeId, (inactiveCounts.get(a.dutyTypeId) ?? 0) + 1);
    }
  }

  let coveredCount = 0;
  let unassignedCount = 0;

  const rows: CoverageRow[] = activeDutyTypes(dutyTypes).map((dutyType) => {
    const activeCount = activeCounts.get(dutyType.id) ?? 0;
    const inactiveCount = inactiveCounts.get(dutyType.id) ?? 0;
    const isUnassigned = activeCount === 0;
    if (isUnassigned) unassignedCount += 1;
    else coveredCount += 1;
    return { dutyType, activeCount, inactiveCount, isUnassigned };
  });

  return {
    rows,
    totalDutyTypes: rows.length,
    coveredCount,
    unassignedCount,
  };
}

/** Toggles the highlighted Duty type id across the Round Matrix (clicking the active id clears). */
export function toggleHighlightedDutyType(currentId: number | null, clickedId: number): number | null {
  return currentId === clickedId ? null : clickedId;
}

/** Whether a Round Matrix cell contains the currently highlighted Duty type. */
export function cellMatchesHighlight(
  cell: Pick<RoundMatrixCell, "duties">,
  highlightedDutyTypeId: number | null,
): boolean {
  if (highlightedDutyTypeId === null) return false;
  return cell.duties.some((d) => d.dutyTypeId === highlightedDutyTypeId);
}
