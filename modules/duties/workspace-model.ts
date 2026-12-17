// Pure, client-safe Staff Duties workspace projection module.
//
// Owns every coordinated read-model behind one seam: Round matrix, Coverage (reused by Home tile
// and guide badges), Fairness tally + per-Student fairness counts, Draft publish summary,
// Current/archived round readout + plain-text export, and inline Draft cell picker option ranking.
import { groupSections } from "@/lib/group-sections";
import { zonedParts } from "@/lib/time";
import { compareDutyOrder, groupByDutyArea, sortByDutyOrder } from "./duty-order";
import { activeDutyTypes, type DutyType } from "./duty-types-validation";
import {
  formatRoundTitle,
  type DraftRoundColumn,
  type DutyAssignment,
  type DutyPlanMeta,
  type DutyPlanStudent,
  type FairnessWindow,
  type PublishedRound,
} from "./plans-model";

export const DEFAULT_RECENT_ROUNDS = 10;

export type RoundWindow = "recent" | "all";

export type DutiesFilter = {
  groupId: number | null;
  search: string;
  unassignedOnly: boolean;
  showInactive?: boolean;
};

export type DutiesLocale = {
  locale: string;
  dateFormat?: string;
  compare: (a: string, b: string) => number;
  formatFullName: (student: DutyPlanStudent) => string;
  formatDate: (iso: string) => string;
  formatNumber?: (n: number) => string;
};

export type RoundMatrixColumn = {
  key: string;
  planId: number;
  kind: "archived" | "active" | "planned" | "draft";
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
   * The rows split by Group when `groupBy` is given (Groups A–Z, then no Group; Clubs ignored,
   * delegated to `lib/group-sections.ts`), else one section with every row.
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
  /** Distinct inactive Students assigned to at least one active Duty type. */
  inactiveStudentCount: number;
  /** Unassigned active Duty types plus distinct inactive Students on active Duty types. */
  gapCount: number;
};

export type FairnessHeatTier = "neutral" | 0 | 1 | 2 | 3 | 4;

/** Active Duty type ID targeted by clickable column sorting (Total stays strictly neutral). */
export type FairnessSortTarget = number;

export type FairnessSortDirection = "asc" | "desc";

export type FairnessSort = {
  dutyTypeId: FairnessSortTarget;
  direction: FairnessSortDirection;
} | null;

export type FairnessColumn = {
  dutyType: DutyType;
  /** Minimum count across visible active Students in this column, or null if none are visible. */
  min: number | null;
  /** Maximum count across visible active Students in this column, or null if none are visible. */
  max: number | null;
};

export type FairnessCell = {
  dutyTypeId: number;
  count: number;
  /** Normalized 0..1 ratio across visible active Students, or null when neutral/tied/inactive. */
  heatRatio: number | null;
  /** Discrete 5-step green -> yellow -> red heat tier, or "neutral" when tied/empty/inactive. */
  heatTier: FairnessHeatTier;
};

export type FairnessRow = {
  rowNumber: number;
  student: DutyPlanStudent;
  /** True when the Student is inactive and still assigned on the active plan or open draft. */
  isFlaggedInactive: boolean;
  cells: readonly FairnessCell[];
  /** Sum of counts across displayed active Duty types in the selected window. */
  total: number;
};

export type FairnessAreaGroup = {
  areaId: number;
  areaName: string;
  startIndex: number;
  colSpan: number;
};

/** One Group's Fairness rows; `group` is null for the Students with no Group (or when not grouped). */
export type FairnessSection = {
  group: RoundMatrixGroup | null;
  rows: readonly FairnessRow[];
};

export type FairnessTallyModel = {
  window: FairnessWindow;
  columns: readonly FairnessColumn[];
  areaGroups: readonly FairnessAreaGroup[];
  /** True only when 2+ distinct Duty areas have active columns in the heatmap. */
  showAreaHeaders: boolean;
  rows: readonly FairnessRow[];
  /**
   * The rows split by Group when `groupBy` is given (Groups A–Z, then no Group; Clubs ignored,
   * delegated to `lib/group-sections.ts`), else one section with every row.
   */
  sections: readonly FairnessSection[];
  totalPublishedRounds: number;
  includedPublishedRounds: number;
  includesDraft: boolean;
  activeStudentCount: number;
  hiddenInactiveCount: number;
};

export type StudentFairnessMap = ReadonlyMap<number, ReadonlyMap<number, number>>;

export type InactiveStudentDraftGroup = {
  student: DutyPlanStudent;
  dutyTypes: readonly DutyType[];
};

export type DraftPublishSummary = {
  updatedStudentCount: number;
  clearedStudentCount: number;
  changedStudentCount: number;
  unassignedDutyTypes: readonly DutyType[];
  /** Blocking inactive Students still present in the draft, sorted by name with canonical Duties. */
  inactiveStudents: readonly InactiveStudentDraftGroup[];
  /** Active Students currently holding zero Duties in the draft (drives fair-assign availability). */
  unassignedActiveStudentCount: number;
  canPublish: boolean;
};

export type DutiesWorkspaceInput = {
  rounds: readonly PublishedRound[];
  /** Planned rounds (ADR 0018): shown between the active plan and the draft, counted in fairness. */
  planned?: readonly DraftRoundColumn[];
  draft?: DraftRoundColumn | null;
  /** Full Duty type catalog (active + retired); active-only filtering happens internally. */
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  filter: DutiesFilter;
  roundWindow: RoundWindow;
  recentLimit?: number;
  fairnessWindow: FairnessWindow;
  fairnessSort: FairnessSort;
  /** When given, splits Round matrix rows into one section per Group (Clubs ignored). */
  groupBy?: readonly RoundMatrixGroup[];
  locale: DutiesLocale;
};

export type DutiesWorkspaceModel = {
  activeRound: PublishedRound | null;
  matrix: RoundMatrixModel;
  coverage: CoverageSummary;
  fairness: FairnessTallyModel;
  fairnessMap: StudentFairnessMap;
  publishSummary: DraftPublishSummary | null;
};

export type RoundSource = {
  kind: "active" | "archived" | "draft";
  plan: DutyPlanMeta;
  roundNumber: number | null;
  assignments: readonly DutyAssignment[];
};

export type RoundReadoutSubView = "byStudent" | "byDuty";

export type RoundReadoutInput = {
  round: Pick<RoundSource, "assignments">;
  /**
   * Optional assignment set used to evaluate `filter.unassignedOnly` (defaults to `round.assignments`).
   * On `/duties`, pass the active round's assignments so "Unassigned only" stays consistent across
   * Round Matrix, Fairness Tally, and Current Round even when inspecting a historical round.
   */
  unassignedTargetAssignments?: readonly DutyAssignment[];
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  filter: DutiesFilter;
  /**
   * Historical snapshot mode (used on `/duties/[id]`): lists only Duty types and Students that
   * actually had assignments in `round`, omitting unassigned Duty types and unassigned Students.
   */
  assignedOnly?: boolean;
  /** When given, splits By Student rows into one section per Group (Clubs ignored). */
  groupBy?: readonly RoundMatrixGroup[];
  locale: Pick<DutiesLocale, "locale" | "compare" | "formatFullName">;
};

export type RoundStudentRow = {
  rowNumber: number;
  student: DutyPlanStudent;
  /** True when the Student is inactive and still assigned in this round. */
  isFlaggedInactive: boolean;
  duties: readonly DutyType[];
  isEmpty: boolean;
};

/** One Group's By Student readout rows; `group` is null for Students with no Group (or ungrouped). */
export type RoundStudentSection = {
  group: RoundMatrixGroup | null;
  rows: readonly RoundStudentRow[];
};

export type RoundStudentReadout = {
  rows: readonly RoundStudentRow[];
  /**
   * The rows split by Group when `groupBy` is given (Groups A–Z, then no Group; Clubs ignored,
   * delegated to `lib/group-sections.ts`), else one section with every row.
   */
  sections: readonly RoundStudentSection[];
  /** Total eligible Students before Group/Club, search, and Unassigned-only filters. */
  totalEligibleCount: number;
  activeStudentCount: number;
  assignedCount: number;
  unassignedCount: number;
};

export type RoundDutyRow = {
  dutyType: DutyType;
  isRetired: boolean;
  assignees: readonly DutyPlanStudent[];
  activeAssigneeCount: number;
  inactiveAssigneeCount: number;
  /** True when zero active Students are assigned to this Duty type in this round. */
  isUnassigned: boolean;
};

export type RoundDutyReadout = {
  rows: readonly RoundDutyRow[];
  /** Total included Duty types before shared filters. */
  totalDutyCount: number;
  coveredCount: number;
  unassignedCount: number;
};

export type RoundReadoutModel = {
  byStudent: RoundStudentReadout;
  byDuty: RoundDutyReadout;
};

export type RoundTextLabels = {
  unassigned: string;
  inactive: string;
  retired: string;
  empty: string;
  noGroup?: string;
};

export type FormatRoundReadoutAsTextInput =
  | {
      view: "byStudent";
      heading: string;
      subtitle?: string | null;
      rows: readonly RoundStudentRow[];
      sections?: readonly RoundStudentSection[];
      formatFullName: (s: DutyPlanStudent) => string;
      labels: RoundTextLabels;
    }
  | {
      view: "byDuty";
      heading: string;
      subtitle?: string | null;
      rows: readonly RoundDutyRow[];
      formatFullName: (s: DutyPlanStudent) => string;
      labels: RoundTextLabels;
    };

export type DraftPickerOption = {
  dutyType: DutyType;
  /** Live active-Student count assigned to this Duty type in the shared draft. */
  draftCount: number;
  /** True when zero active Students are assigned (`draftCount === 0`). */
  isUnassigned: boolean;
  /** This Student's live fairness count for this Duty type in the current Fairness window. */
  fairnessCount: number;
  /** True when this Duty type is currently assigned to this Student in the draft. */
  isSelected: boolean;
};

export type BuildDraftPickerOptionsInput = {
  dutyTypes: readonly DutyType[];
  coverage: CoverageSummary;
  fairnessMap: StudentFairnessMap;
  studentId: number;
  currentDutyIds: readonly number[];
  query: string;
  locale: string;
};

// ── Internal helpers ──────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, "0");

const sortedKey = (ids: readonly number[] | undefined) =>
  ids && ids.length > 0 ? ids.toSorted((a, b) => a - b).join(",") : "";

function sectionStudentsByGroup<T extends { student: DutyPlanStudent }>(
  items: readonly T[],
  groupBy: readonly RoundMatrixGroup[] | undefined,
  locale: Pick<DutiesLocale, "compare" | "formatFullName">,
): { group: RoundMatrixGroup | null; rows: T[] }[] {
  if (!groupBy) return [{ group: null, rows: [...items] }];
  const realGroups = groupBy.filter((g) => g.kind === "group");
  const realGroupIds = new Set(realGroups.map((g) => g.id));
  const tagged = items.map((entry) => ({
    entry,
    name: locale.formatFullName(entry.student),
    groupId: entry.student.groupIds.find((id) => realGroupIds.has(id)) ?? null,
  }));
  return groupSections(tagged, realGroups, locale.compare).map((section) => ({
    group: section.group,
    rows: section.students.map((item) => item.entry),
  }));
}

function makeCompareNames(locale: Pick<DutiesLocale, "compare" | "formatFullName">) {
  return (a: DutyPlanStudent, b: DutyPlanStudent) =>
    locale.compare(locale.formatFullName(a), locale.formatFullName(b));
}

function formatShortRoundDate(iso: string, dateFormat = "DD.MM.YYYY"): string {
  const { month, day } = zonedParts(iso);
  const mIndex = dateFormat.indexOf("M");
  const dIndex = dateFormat.indexOf("D");
  if (mIndex !== -1 && dIndex !== -1 && mIndex < dIndex) {
    const sep = dateFormat.includes("/") ? "/" : ".";
    return `${pad2(month)}${sep}${pad2(day)}`;
  }
  return `${pad2(day)}.${pad2(month)}`;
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

function selectFairnessRounds(
  rounds: readonly PublishedRound[],
  window: FairnessWindow,
): readonly PublishedRound[] {
  if (window === "all") return rounds;
  const limit = window === "last10" ? 10 : 20;
  if (rounds.length <= limit) return rounds;
  return rounds.slice(-limit);
}

function matchesDutiesFilter(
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

type EligibleDutyStudent = {
  student: DutyPlanStudent;
  isFlaggedInactive: boolean;
};

type FilteredDutyStudents = {
  rows: readonly EligibleDutyStudent[];
  activeStudentCount: number;
  hiddenInactiveCount: number;
};

function resolveEligibleStudents(
  activeRound: PublishedRound | null,
  draft: DraftRoundColumn | null,
  planned: readonly DraftRoundColumn[],
  students: readonly DutyPlanStudent[],
  filter: DutiesFilter,
  locale: Pick<DutiesLocale, "locale" | "compare" | "formatFullName">,
): FilteredDutyStudents {
  const activeAssigned = new Set((activeRound?.assignments ?? []).map((a) => a.studentId));
  const draftAssigned = new Set((draft?.assignments ?? []).map((a) => a.studentId));
  const plannedAssigned = new Set(planned.flatMap((p) => p.assignments.map((a) => a.studentId)));
  const targetAssigned = draft ? draftAssigned : activeAssigned;
  const compareNames = makeCompareNames(locale);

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
      activeAssigned.has(student.id) || draftAssigned.has(student.id) || plannedAssigned.has(student.id);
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
        !targetAssigned.has(student.id),
        locale.formatFullName,
        locale.locale,
      ),
    )
    .sort((a, b) => compareNames(a.student, b.student));

  return { rows, activeStudentCount, hiddenInactiveCount };
}

function summarizeDraftPublishInternal(
  dutyTypes: readonly DutyType[],
  activeTypes: readonly DutyType[],
  activeAssignments: readonly DutyAssignment[],
  draftAssignments: readonly DutyAssignment[],
  students: readonly DutyPlanStudent[],
  compareNames: (a: DutyPlanStudent, b: DutyPlanStudent) => number,
): DraftPublishSummary {
  const studentsById = new Map(students.map((s) => [s.id, s]));
  const typeById = new Map(dutyTypes.map((d) => [d.id, d]));

  const inactiveByStudent = new Map<
    number,
    { student: DutyPlanStudent; dutiesById: Map<number, DutyType> }
  >();
  const activeCoveredTypeIds = new Set<number>();
  const draftByStudent = new Map<number, number[]>();

  for (const a of draftAssignments) {
    const student = studentsById.get(a.studentId);
    const dutyType = typeById.get(a.dutyTypeId);
    if (student && !student.isActive && dutyType) {
      let entry = inactiveByStudent.get(student.id);
      if (!entry) {
        entry = { student, dutiesById: new Map() };
        inactiveByStudent.set(student.id, entry);
      }
      entry.dutiesById.set(dutyType.id, dutyType);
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
  let unassignedActiveStudentCount = 0;

  for (const student of students) {
    if (!student.isActive) continue;
    const prev = prevByStudent.get(student.id) ?? [];
    const next = draftByStudent.get(student.id) ?? [];
    if (next.length === 0) unassignedActiveStudentCount += 1;
    if (sortedKey(prev) === sortedKey(next)) continue;
    if (next.length > 0) updatedStudentCount += 1;
    else clearedStudentCount += 1;
  }

  const unassignedDutyTypes = activeTypes.filter((d) => !activeCoveredTypeIds.has(d.id));
  const inactiveStudents: InactiveStudentDraftGroup[] = Array.from(inactiveByStudent.values())
    .sort((a, b) => compareNames(a.student, b.student))
    .map(({ student, dutiesById }) => ({
      student,
      dutyTypes: sortByDutyOrder(Array.from(dutiesById.values())),
    }));

  return {
    updatedStudentCount,
    clearedStudentCount,
    changedStudentCount: updatedStudentCount + clearedStudentCount,
    unassignedDutyTypes,
    inactiveStudents,
    unassignedActiveStudentCount,
    canPublish: inactiveStudents.length === 0,
  };
}

// ── Shared exported helpers ───────────────────────────────────

/**
 * Computes the Coverage (`Verteilung`) summary across active (non-retired) Duty types in canonical
 * order, counting live active-Student assignees per Duty type plus distinct inactive Students on
 * active Duty types (`gapCount = unassignedCount + inactiveStudentCount`).
 *
 * Reused by the Duties workspace, Draft editor, and Duties' Home tile / guide badge (`hub-summary.ts`).
 */
export function buildCoverage(
  dutyTypes: readonly DutyType[],
  assignments: readonly DutyAssignment[],
  activeStudentIds: ReadonlySet<number>,
): CoverageSummary {
  const activeTypes = sortByDutyOrder(activeDutyTypes(dutyTypes));
  const activeTypeIds = new Set(activeTypes.map((d) => d.id));
  const activeCounts = new Map<number, number>();
  const inactiveCounts = new Map<number, number>();
  const inactiveStudentIds = new Set<number>();

  for (const a of assignments) {
    if (!activeTypeIds.has(a.dutyTypeId)) continue;
    if (activeStudentIds.has(a.studentId)) {
      activeCounts.set(a.dutyTypeId, (activeCounts.get(a.dutyTypeId) ?? 0) + 1);
    } else {
      inactiveCounts.set(a.dutyTypeId, (inactiveCounts.get(a.dutyTypeId) ?? 0) + 1);
      inactiveStudentIds.add(a.studentId);
    }
  }

  let coveredCount = 0;
  let unassignedCount = 0;

  const rows: CoverageRow[] = activeTypes.map((dutyType) => {
    const activeCount = activeCounts.get(dutyType.id) ?? 0;
    const inactiveCount = inactiveCounts.get(dutyType.id) ?? 0;
    const isUnassigned = activeCount === 0;
    if (isUnassigned) unassignedCount += 1;
    else coveredCount += 1;
    return { dutyType, activeCount, inactiveCount, isUnassigned };
  });

  const inactiveStudentCount = inactiveStudentIds.size;
  return {
    rows,
    totalDutyTypes: rows.length,
    coveredCount,
    unassignedCount,
    inactiveStudentCount,
    gapCount: unassignedCount + inactiveStudentCount,
  };
}

/**
 * Builds a `studentId -> dutyTypeId -> count` map over the selected published window plus optional
 * live open-draft assignments (active Duty types only). Reused by `projectDutiesWorkspace` and
 * `planFairDraftAssignments` so fairness badges, the heatmap, and fair-assign stay in exact sync.
 */
export function buildStudentFairnessMap(input: {
  rounds: readonly PublishedRound[];
  planned?: readonly DraftRoundColumn[];
  draft?: DraftRoundColumn | null;
  dutyTypes: readonly DutyType[];
  window: FairnessWindow;
}): StudentFairnessMap {
  const { rounds, planned = [], draft = null, dutyTypes, window } = input;
  const activeTypeIds = new Set(activeDutyTypes(dutyTypes).map((d) => d.id));
  const selectedRounds = selectFairnessRounds(rounds, window);

  const countsByStudent = new Map<number, Map<number, number>>();
  const addAssignment = (studentId: number, dutyTypeId: number) => {
    if (!activeTypeIds.has(dutyTypeId)) return;
    let byDuty = countsByStudent.get(studentId);
    if (!byDuty) {
      byDuty = new Map<number, number>();
      countsByStudent.set(studentId, byDuty);
    }
    byDuty.set(dutyTypeId, (byDuty.get(dutyTypeId) ?? 0) + 1);
  };

  for (const round of selectedRounds) {
    for (const a of round.assignments) {
      addAssignment(a.studentId, a.dutyTypeId);
    }
  }
  for (const round of draft ? [...planned, draft] : planned) {
    for (const a of round.assignments) {
      addAssignment(a.studentId, a.dutyTypeId);
    }
  }

  return countsByStudent;
}

/** Returns the Student's raw integer count for an active Duty type (0 when absent). */
export function fairnessCountFor(
  fairnessMap: StudentFairnessMap,
  studentId: number,
  dutyTypeId: number,
): number {
  return fairnessMap.get(studentId)?.get(dutyTypeId) ?? 0;
}

/**
 * Clickable Duty column sort cycle:
 * - Unsorted or different Duty column -> fewest first (`asc`)
 * - Same Duty column `asc` -> most first (`desc`)
 * - Same Duty column `desc` -> `null` (reset to default alphabetical)
 */
export function nextFairnessSort(
  current: FairnessSort,
  clickedDutyTypeId: FairnessSortTarget,
): FairnessSort {
  if (!current || current.dutyTypeId !== clickedDutyTypeId) {
    return { dutyTypeId: clickedDutyTypeId, direction: "asc" };
  }
  if (current.direction === "asc") {
    return { dutyTypeId: clickedDutyTypeId, direction: "desc" };
  }
  return null;
}

/** Whether a Round Matrix cell contains the currently highlighted Duty type. */
export function cellMatchesHighlight(
  cell: Pick<RoundMatrixCell, "duties">,
  highlightedDutyTypeId: number | null,
): boolean {
  if (highlightedDutyTypeId === null) return false;
  return cell.duties.some((d) => d.dutyTypeId === highlightedDutyTypeId);
}

/**
 * Formats the heading for any round shown in the Current Round readout:
 * - Published rounds reuse `formatRoundTitle` (`<title> (#N)` or `#N · <date>`).
 * - Draft previews use the trimmed custom title when present, falling back to `draftFallbackLabel`.
 */
export function formatRoundHeading(
  round: Pick<RoundSource, "kind" | "plan" | "roundNumber">,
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

// ── Primary workspace projection ──────────────────────────────

/**
 * Projects the full Staff Duties workspace (`/duties` and `/duties/draft`) from one dataset:
 * Round matrix (with optional Group sections delegated to `lib/group-sections.ts`), Coverage,
 * Fairness tally heatmap, shared `fairnessMap` (reused by the Draft cell picker without a second
 * pass), and Draft publish summary when editing an open draft.
 */
export function projectDutiesWorkspace(input: DutiesWorkspaceInput): DutiesWorkspaceModel {
  const {
    rounds,
    planned: unorderedPlanned = [],
    draft = null,
    dutyTypes,
    students,
    filter,
    roundWindow,
    recentLimit = DEFAULT_RECENT_ROUNDS,
    fairnessWindow,
    fairnessSort,
    groupBy,
    locale,
  } = input;

  const formatNumber = locale.formatNumber ?? String;
  const dateFormat = locale.dateFormat ?? "DD.MM.YYYY";
  const compareNames = makeCompareNames(locale);

  const activeRound = rounds.find((r) => r.plan.status === "active") ?? null;
  const activeTypes = sortByDutyOrder(activeDutyTypes(dutyTypes));
  const dutyById = new Map(dutyTypes.map((d) => [d.id, d]));

  // One eligible-Student pass shared by Round Matrix and Fairness Tally.
  const {
    rows: filtered,
    activeStudentCount,
    hiddenInactiveCount,
  } = resolveEligibleStudents(activeRound, draft, unorderedPlanned, students, filter, locale);

  // 1. Round Matrix
  const visiblePublished = selectPublishedRounds(rounds, roundWindow, recentLimit);
  const matrixColumns: RoundMatrixColumn[] = visiblePublished.map((round) => ({
    key: `plan-${round.plan.id}`,
    planId: round.plan.id,
    kind: round.plan.status === "active" ? "active" : "archived",
    roundNumber: round.roundNumber,
    roundLabel: `#${formatNumber(round.roundNumber)}`,
    shortDate: round.plan.publishedAt ? formatShortRoundDate(round.plan.publishedAt, dateFormat) : "",
    fullTitle: formatRoundTitle(round.plan, round.roundNumber, locale.formatDate, formatNumber),
    customTitle: round.plan.title?.trim() || null,
    publishedAt: round.plan.publishedAt,
    publishedByName: round.plan.publishedByName,
  }));

  const planned = [...unorderedPlanned].sort(
    (a, b) => Date.parse(a.plan.publishedAt ?? "") - Date.parse(b.plan.publishedAt ?? "") || a.plan.id - b.plan.id,
  );
  for (const round of planned) {
    matrixColumns.push({
      key: `plan-${round.plan.id}`,
      planId: round.plan.id,
      kind: "planned",
      roundNumber: null,
      roundLabel: "",
      shortDate: round.plan.publishedAt ? formatShortRoundDate(round.plan.publishedAt, dateFormat) : "",
      fullTitle: round.plan.title?.trim() || "",
      customTitle: round.plan.title?.trim() || null,
      publishedAt: round.plan.publishedAt,
      publishedByName: round.plan.publishedByName,
    });
  }

  if (draft) {
    matrixColumns.push({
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

  for (const round of [...visiblePublished, ...planned]) {
    indexPlanAssignments(round.plan.id, round.assignments);
  }
  if (draft) {
    indexPlanAssignments(draft.plan.id, draft.assignments);
  }

  const sectioned = sectionStudentsByGroup(filtered, groupBy, locale);

  const matrixRows: RoundMatrixRow[] = sectioned
    .flatMap((s) => s.rows)
    .map(({ student, isFlaggedInactive }, idx) => ({
      rowNumber: idx + 1,
      student,
      isFlaggedInactive,
      cells: matrixColumns.map((col) => {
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
    const sectionRows = matrixRows.slice(offset, offset + s.rows.length);
    offset += s.rows.length;
    return { group: s.group, rows: sectionRows };
  });

  const matrix: RoundMatrixModel = {
    columns: matrixColumns,
    rows: matrixRows,
    sections,
    totalPublishedRounds: rounds.length,
    visiblePublishedRounds: visiblePublished.length,
    hiddenRoundCount: Math.max(0, rounds.length - visiblePublished.length),
    activeStudentCount,
    hiddenInactiveCount,
  };

  // 2. Coverage (against open draft when present, else active round)
  const activeStudentIds = new Set<number>();
  for (const s of students) {
    if (s.isActive) activeStudentIds.add(s.id);
  }
  const coverageAssignments = draft ? draft.assignments : (activeRound?.assignments ?? []);
  const coverage = buildCoverage(activeTypes, coverageAssignments, activeStudentIds);

  // 3. Fairness Tally + shared fairnessMap
  const selectedFairnessRounds = selectFairnessRounds(rounds, fairnessWindow);
  const fairnessMap = buildStudentFairnessMap({
    rounds,
    planned,
    draft,
    dutyTypes: activeTypes,
    window: fairnessWindow,
  });

  const visibleActive = filtered.filter(({ student }) => student.isActive);
  const fairnessColumns: FairnessColumn[] = activeTypes.map((dutyType) => {
    if (visibleActive.length === 0) {
      return { dutyType, min: null, max: null };
    }
    let min = Infinity;
    let max = -Infinity;
    for (const { student } of visibleActive) {
      const count = fairnessCountFor(fairnessMap, student.id, dutyType.id);
      if (count < min) min = count;
      if (count > max) max = count;
    }
    return { dutyType, min, max };
  });

  const unsortedFairnessRows: Omit<FairnessRow, "rowNumber">[] = filtered.map(
    ({ student, isFlaggedInactive }) => {
      let total = 0;
      const cells: FairnessCell[] = fairnessColumns.map((col) => {
        const count = fairnessCountFor(fairnessMap, student.id, col.dutyType.id);
        total += count;

        if (!student.isActive || col.min === null || col.max === null || col.max === col.min) {
          return {
            dutyTypeId: col.dutyType.id,
            count,
            heatRatio: null,
            heatTier: "neutral",
          };
        }

        const heatRatio = (count - col.min) / (col.max - col.min);
        const heatTier = Math.round(heatRatio * 4) as 0 | 1 | 2 | 3 | 4;
        return {
          dutyTypeId: col.dutyType.id,
          count,
          heatRatio,
          heatTier,
        };
      });
      return { student, isFlaggedInactive, cells, total };
    },
  );

  const sortColIndex = fairnessSort
    ? fairnessColumns.findIndex((c) => c.dutyType.id === fairnessSort.dutyTypeId)
    : -1;
  const sortDir = fairnessSort?.direction === "asc" ? 1 : -1;

  const fairnessByStudent = new Map(unsortedFairnessRows.map((row) => [row.student.id, row]));
  let fairnessRowNumber = 0;
  const fairnessSections: FairnessSection[] = sectioned.map((sec) => {
    const secRows = sec.rows
      .map((entry) => fairnessByStudent.get(entry.student.id)!)
      .slice();
    if (sortColIndex !== -1) {
      secRows.sort(
        (a, b) =>
          (a.cells[sortColIndex].count - b.cells[sortColIndex].count) * sortDir ||
          compareNames(a.student, b.student),
      );
    }
    return {
      group: sec.group,
      rows: secRows.map((row) => ({
        rowNumber: ++fairnessRowNumber,
        ...row,
      })),
    };
  });
  const fairnessRows: FairnessRow[] = fairnessSections.flatMap((s) => s.rows);

  const groupedCols = groupByDutyArea(fairnessColumns, (col) => col.dutyType);
  let cursor = 0;
  const areaGroups: FairnessAreaGroup[] = groupedCols.groups.map((group) => {
    const span: FairnessAreaGroup = {
      areaId: group.areaId,
      areaName: group.areaName,
      startIndex: cursor,
      colSpan: group.items.length,
    };
    cursor += group.items.length;
    return span;
  });

  const fairness: FairnessTallyModel = {
    window: fairnessWindow,
    columns: fairnessColumns,
    areaGroups,
    showAreaHeaders: groupedCols.showHeaders,
    rows: fairnessRows,
    sections: fairnessSections,
    totalPublishedRounds: rounds.length,
    includedPublishedRounds: selectedFairnessRounds.length,
    includesDraft: draft !== null,
    activeStudentCount,
    hiddenInactiveCount,
  };

  // 4. Draft publish summary (only when editing an open draft)
  const publishSummary = draft
    ? summarizeDraftPublishInternal(
        dutyTypes,
        activeTypes,
        activeRound?.assignments ?? [],
        draft.assignments,
        students,
        compareNames,
      )
    : null;

  return {
    activeRound,
    matrix,
    coverage,
    fairness,
    fairnessMap,
    publishSummary,
  };
}

// ── Current & archived round readout ──────────────────────────

/**
 * Projects any single round (`active`, `archived`, or `draft`) into both **By Student** and
 * **By Duty** readouts. Set `assignedOnly: true` for immutable `/duties/[id]` archive pages to
 * show only Duty types and Students that actually had assignments in that round.
 */
export function projectRoundReadout(input: RoundReadoutInput): RoundReadoutModel {
  const {
    round,
    unassignedTargetAssignments,
    dutyTypes,
    students,
    filter,
    assignedOnly = false,
    groupBy,
    locale,
  } = input;

  const compareNames = makeCompareNames(locale);
  const orderedDutyTypes = sortByDutyOrder(dutyTypes);
  const dutyById = new Map(orderedDutyTypes.map((d) => [d.id, d]));
  const studentsById = new Map(students.map((s) => [s.id, s]));

  // Index assignments once for both By Student and By Duty views.
  const dutiesByStudent = new Map<number, DutyType[]>();
  const assigneesByDuty = new Map<number, DutyPlanStudent[]>();

  for (const a of round.assignments) {
    const duty = dutyById.get(a.dutyTypeId);
    const student = studentsById.get(a.studentId);
    if (duty && student) {
      let studentDuties = dutiesByStudent.get(a.studentId);
      if (!studentDuties) {
        studentDuties = [];
        dutiesByStudent.set(a.studentId, studentDuties);
      }
      studentDuties.push(duty);

      let dutyAssignees = assigneesByDuty.get(a.dutyTypeId);
      if (!dutyAssignees) {
        dutyAssignees = [];
        assigneesByDuty.set(a.dutyTypeId, dutyAssignees);
      }
      dutyAssignees.push(student);
    }
  }
  for (const list of dutiesByStudent.values()) {
    list.sort(compareDutyOrder);
  }

  // By Student
  let activeStudentCount = 0;
  const eligible: { student: DutyPlanStudent; duties: DutyType[]; isFlaggedInactive: boolean }[] =
    [];

  for (const student of students) {
    const duties = dutiesByStudent.get(student.id) ?? [];
    if (assignedOnly) {
      if (duties.length === 0) continue;
      if (student.isActive) activeStudentCount += 1;
      eligible.push({ student, duties, isFlaggedInactive: !student.isActive });
      continue;
    }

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

  const filteredStudents = eligible
    .filter(({ student }) =>
      matchesDutiesFilter(
        student,
        filter,
        !targetAssignedStudentIds.has(student.id),
        locale.formatFullName,
        locale.locale,
      ),
    )
    .sort((a, b) => compareNames(a.student, b.student));

  const sectionedStudents = sectionStudentsByGroup(filteredStudents, groupBy, locale);

  let studentAssignedCount = 0;
  let studentUnassignedCount = 0;
  let rowNumber = 0;

  const studentSections: RoundStudentSection[] = sectionedStudents.map((sec) => ({
    group: sec.group,
    rows: sec.rows.map(({ student, duties, isFlaggedInactive }) => {
      const isEmpty = duties.length === 0;
      if (isEmpty) studentUnassignedCount += 1;
      else studentAssignedCount += 1;
      return {
        rowNumber: ++rowNumber,
        student,
        isFlaggedInactive,
        duties,
        isEmpty,
      };
    }),
  }));
  const studentRows: RoundStudentRow[] = studentSections.flatMap((s) => s.rows);

  // By Duty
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

  const hasStudentFilter = !assignedOnly && (filter.groupId !== null || filter.search.trim().length > 0);
  let totalDutyCount = 0;
  let dutyCoveredCount = 0;
  let dutyUnassignedCount = 0;
  const dutyRows: RoundDutyRow[] = [];

  for (const dutyType of orderedDutyTypes) {
    const rawAssignees = assigneesByDuty.get(dutyType.id) ?? [];
    const isRetired = dutyType.retiredAt !== null;
    if (assignedOnly && rawAssignees.length === 0) continue;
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
              locale.formatFullName,
              locale.locale,
            ),
          )
        : rawAssignees
    ).toSorted(compareNames);

    if (!assignedOnly) {
      if (filter.unassignedOnly) {
        if (!isUnassignedInTarget) continue;
        if (hasStudentFilter && visibleAssignees.length === 0) continue;
      } else if (hasStudentFilter && visibleAssignees.length === 0) {
        continue;
      }
    }

    let activeAssigneeCount = 0;
    let inactiveAssigneeCount = 0;
    for (const s of visibleAssignees) {
      if (s.isActive) activeAssigneeCount += 1;
      else inactiveAssigneeCount += 1;
    }

    if (isUnassigned) dutyUnassignedCount += 1;
    else dutyCoveredCount += 1;

    dutyRows.push({
      dutyType,
      isRetired,
      assignees: visibleAssignees,
      activeAssigneeCount,
      inactiveAssigneeCount,
      isUnassigned,
    });
  }

  return {
    byStudent: {
      rows: studentRows,
      sections: studentSections,
      totalEligibleCount: eligible.length,
      activeStudentCount,
      assignedCount: studentAssignedCount,
      unassignedCount: studentUnassignedCount,
    },
    byDuty: {
      rows: dutyRows,
      totalDutyCount,
      coveredCount: dutyCoveredCount,
      unassignedCount: dutyUnassignedCount,
    },
  };
}

/**
 * Formats the currently displayed Current Round readout (`byStudent` or `byDuty`, respecting any
 * active filters) as clean, locale-aware plain text ready to paste into chat or Core Announcements.
 */
export function formatRoundReadoutAsText(input: FormatRoundReadoutAsTextInput): string {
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
    const formatRow = (row: RoundStudentRow) => {
      const dutiesText =
        row.duties.length === 0 ? "-" : row.duties.map(formatDutyLabel).join(", ");
      return `${row.rowNumber}. ${formatStudentLabel(row.student)} — ${dutiesText}`;
    };
    const grouped = input.sections && input.sections.some((s) => s.group !== null);
    if (!grouped) {
      bodyLines = input.rows.map(formatRow);
    } else {
      bodyLines = [];
      input.sections!.forEach((section, idx) => {
        if (idx > 0) bodyLines.push("");
        bodyLines.push(section.group?.name ?? labels.noGroup ?? "");
        for (const row of section.rows) {
          bodyLines.push(formatRow(row));
        }
      });
    }
  } else {
    const formatRow = (row: RoundDutyRow) => {
      const assigneesText =
        row.assignees.length === 0
          ? labels.unassigned
          : row.assignees.map(formatStudentLabel).join(", ");
      return `${formatDutyLabel(row.dutyType)}: ${assigneesText}`;
    };

    const grouped = groupByDutyArea(input.rows, (row) => row.dutyType);
    if (!grouped.showHeaders) {
      bodyLines = grouped.groups.flatMap((group) => group.items).map(formatRow);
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

// ── Inline Draft cell picker options ──────────────────────────

/**
 * Computes active Duty options for the inline Draft cell picker with live draft counts,
 * per-Student live fairness counts, selection state, and locale-aware code/name search
 * (ranking exact code matches and code prefix matches first while preserving canonical order).
 */
export function buildDraftPickerOptions(
  input: BuildDraftPickerOptionsInput,
): DraftPickerOption[] {
  const { dutyTypes, coverage, fairnessMap, studentId, currentDutyIds, query, locale } = input;
  const activeTypes = sortByDutyOrder(activeDutyTypes(dutyTypes));
  const coverageById = new Map(coverage.rows.map((r) => [r.dutyType.id, r]));
  const selectedSet = new Set(currentDutyIds);
  const needle = query.trim().toLocaleLowerCase(locale);

  const exactCode: DraftPickerOption[] = [];
  const prefixCode: DraftPickerOption[] = [];
  const otherMatches: DraftPickerOption[] = [];

  for (const dutyType of activeTypes) {
    const codeLower = dutyType.code.toLocaleLowerCase(locale);
    const nameLower = dutyType.name.toLocaleLowerCase(locale);
    const areaLower = dutyType.areaName.toLocaleLowerCase(locale);

    let bucket: DraftPickerOption[] | null = null;
    if (needle.length === 0) {
      bucket = otherMatches;
    } else if (codeLower === needle) {
      bucket = exactCode;
    } else if (codeLower.startsWith(needle)) {
      bucket = prefixCode;
    } else if (
      codeLower.includes(needle) ||
      nameLower.includes(needle) ||
      areaLower.includes(needle)
    ) {
      bucket = otherMatches;
    }

    if (!bucket) continue;

    const cov = coverageById.get(dutyType.id);
    const draftCount = cov?.activeCount ?? 0;
    bucket.push({
      dutyType,
      draftCount,
      isUnassigned: draftCount === 0,
      fairnessCount: fairnessCountFor(fairnessMap, studentId, dutyType.id),
      isSelected: selectedSet.has(dutyType.id),
    });
  }

  const ranked = [...exactCode, ...prefixCode, ...otherMatches];
  return groupByDutyArea(ranked, (opt) => opt.dutyType, { preserveInputOrder: true }).groups.flatMap(
    (group) => group.items,
  );
}
