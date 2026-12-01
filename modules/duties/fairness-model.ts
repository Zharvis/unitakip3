// Pure, client-safe Fairness Tally heatmap view-model for Staff Duties (Spec #147, Ticket #151).
import { groupByDutyArea, sortByDutyOrder } from "./duty-order";
import { activeDutyTypes, type DutyType } from "./duty-types-validation";
import type { DutyAssignment, DutyPlanStudent } from "./plans-model";
import {
  filterEligibleDutyStudents,
  type DraftRoundColumn,
  type DutiesFilter,
  type PublishedRound,
} from "./spreadsheet-model";

export type FairnessWindow = "last10" | "last20" | "all";

export const DEFAULT_FAIRNESS_WINDOW: FairnessWindow = "last10";

export function isFairnessWindow(value: unknown): value is FairnessWindow {
  return value === "last10" || value === "last20" || value === "all";
}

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

export type FairnessTallyModel = {
  window: FairnessWindow;
  columns: readonly FairnessColumn[];
  areaGroups: readonly FairnessAreaGroup[];
  /** True only when 2+ distinct Duty areas have active columns in the heatmap. */
  showAreaHeaders: boolean;
  rows: readonly FairnessRow[];
  totalPublishedRounds: number;
  includedPublishedRounds: number;
  includesDraft: boolean;
  activeStudentCount: number;
  hiddenInactiveCount: number;
};

export type FairnessTallyInput = {
  rounds: readonly PublishedRound[];
  draft?: DraftRoundColumn | null;
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  filter: DutiesFilter;
  window: FairnessWindow;
  sort: FairnessSort;
  compareNames: (a: DutyPlanStudent, b: DutyPlanStudent) => number;
  formatFullName: (s: DutyPlanStudent) => string;
  locale: string;
};

export type StudentFairnessMap = ReadonlyMap<number, ReadonlyMap<number, number>>;

export type StudentFairnessMapInput = {
  rounds: readonly PublishedRound[];
  draft?: DraftRoundColumn | null;
  dutyTypes: readonly DutyType[];
  window: FairnessWindow;
};

export function selectFairnessRounds(
  rounds: readonly PublishedRound[],
  window: FairnessWindow,
): readonly PublishedRound[] {
  if (window === "all") return rounds;
  const limit = window === "last10" ? 10 : 20;
  if (rounds.length <= limit) return rounds;
  return rounds.slice(-limit);
}

/**
 * Builds a `studentId -> dutyTypeId -> count` map over the selected published window plus optional
 * live open-draft assignments (active Duty types only). Reused by both `buildFairnessTally` and
 * the inline Draft cell picker (#152) so fairness badges (`0×`, `1×`, …) stay in exact sync.
 */
export function buildStudentFairnessMap(input: StudentFairnessMapInput): StudentFairnessMap {
  const { rounds, draft = null, dutyTypes, window } = input;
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
  if (draft) {
    for (const a of draft.assignments) {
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

export function buildFairnessTally(input: FairnessTallyInput): FairnessTallyModel {
  const {
    rounds,
    draft = null,
    dutyTypes,
    students,
    filter,
    window,
    sort,
    compareNames,
    formatFullName,
    locale,
  } = input;

  // Columns must be canonical so the Duty area header spans below line up with them.
  const activeTypes = sortByDutyOrder(activeDutyTypes(dutyTypes));
  const selectedRounds = selectFairnessRounds(rounds, window);
  const countsByStudent = buildStudentFairnessMap({ rounds, draft, dutyTypes, window });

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

  const visibleActive = filtered.filter(({ student }) => student.isActive);

  const columns: FairnessColumn[] = activeTypes.map((dutyType) => {
    if (visibleActive.length === 0) {
      return { dutyType, min: null, max: null };
    }
    let min = Infinity;
    let max = -Infinity;
    for (const { student } of visibleActive) {
      const count = fairnessCountFor(countsByStudent, student.id, dutyType.id);
      if (count < min) min = count;
      if (count > max) max = count;
    }
    return { dutyType, min, max };
  });

  const unsortedRows: Omit<FairnessRow, "rowNumber">[] = filtered.map(
    ({ student, isFlaggedInactive }) => {
      let total = 0;
      const cells: FairnessCell[] = columns.map((col) => {
        const count = fairnessCountFor(countsByStudent, student.id, col.dutyType.id);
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
      return {
        student,
        isFlaggedInactive,
        cells,
        total,
      };
    },
  );

  if (sort) {
    const dir = sort.direction === "asc" ? 1 : -1;
    const sortColIndex = columns.findIndex((c) => c.dutyType.id === sort.dutyTypeId);
    if (sortColIndex !== -1) {
      unsortedRows.sort(
        (a, b) =>
          (a.cells[sortColIndex].count - b.cells[sortColIndex].count) * dir ||
          compareNames(a.student, b.student),
      );
    }
  }

  const rows: FairnessRow[] = unsortedRows.map((row, idx) => ({
    rowNumber: idx + 1,
    ...row,
  }));

  const groupedCols = groupByDutyArea(columns, (col) => col.dutyType);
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

  return {
    window,
    columns,
    areaGroups,
    showAreaHeaders: groupedCols.showHeaders,
    rows,
    totalPublishedRounds: rounds.length,
    includedPublishedRounds: selectedRounds.length,
    includesDraft: draft !== null,
    activeStudentCount,
    hiddenInactiveCount,
  };
}

export type FairAssignInput = {
  rounds: readonly PublishedRound[];
  draft: DraftRoundColumn;
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  window: FairnessWindow;
};

/**
 * Exact O(n^3) Hungarian algorithm for square minimum-cost assignment.
 * Returns `result[rowIndex] = colIndex` minimizing the sum of `costs[i][result[i]]`.
 */
function solveMinCostAssignment(costs: readonly (readonly number[])[]): number[] {
  const n = costs.length;
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(n + 1).fill(0);
  const p = new Array<number>(n + 1).fill(0);
  const way = new Array<number>(n + 1).fill(0);

  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(n + 1).fill(Infinity);
    const used = new Array<boolean>(n + 1).fill(false);

    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;

      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = costs[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }

      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const assignment = new Array<number>(n).fill(0);
  for (let j = 1; j <= n; j++) {
    assignment[p[j] - 1] = j - 1;
  }
  return assignment;
}

/**
 * Computes one fair Duty assignment per active Student currently unassigned in `draft`.
 *
 * Balances live coverage across active Duty types (filling 0-count Duties first), then solves
 * minimum-cost assignment using each Student's Fairness Tally counts in `window` (convex cost so
 * balanced turns beat skewed turns) while leaving already-assigned Students, inactive Students,
 * and retired Duty types untouched.
 */
export function planFairDraftAssignments(input: FairAssignInput): DutyAssignment[] {
  const { rounds, draft, dutyTypes, students, window } = input;
  const activeTypes = activeDutyTypes(dutyTypes);
  if (activeTypes.length === 0) return [];

  const assignedStudentIds = new Set(draft.assignments.map((a) => a.studentId));
  const activeStudentsById = new Map<number, DutyPlanStudent>();
  const unassignedStudents: DutyPlanStudent[] = [];
  for (const s of students) {
    if (!s.isActive) continue;
    activeStudentsById.set(s.id, s);
    if (!assignedStudentIds.has(s.id)) {
      unassignedStudents.push(s);
    }
  }
  if (unassignedStudents.length === 0) return [];
  unassignedStudents.sort((a, b) => a.id - b.id);

  // Start from current live coverage of active Students on each active Duty type.
  const coverageCounts = new Map<number, number>(activeTypes.map((d) => [d.id, 0]));
  for (const a of draft.assignments) {
    if (!activeStudentsById.has(a.studentId)) continue;
    const current = coverageCounts.get(a.dutyTypeId);
    if (current !== undefined) {
      coverageCounts.set(a.dutyTypeId, current + 1);
    }
  }

  // Allocate one balanced Duty slot per unassigned Student, always filling lowest coverage first.
  const slots: number[] = [];
  for (let i = 0; i < unassignedStudents.length; i++) {
    let bestDutyId = activeTypes[0].id;
    let bestCount = coverageCounts.get(bestDutyId) ?? 0;
    for (let j = 1; j < activeTypes.length; j++) {
      const candidateId = activeTypes[j].id;
      const candidateCount = coverageCounts.get(candidateId) ?? 0;
      if (candidateCount < bestCount) {
        bestDutyId = candidateId;
        bestCount = candidateCount;
      }
    }
    slots.push(bestDutyId);
    coverageCounts.set(bestDutyId, bestCount + 1);
  }

  const fairnessMap = buildStudentFairnessMap({ rounds, draft: null, dutyTypes, window });

  // Track each Student's Duties from the most recent published round so equal fairness ties avoid
  // immediate back-to-back repeats without ever overriding a strictly fairer count.
  const previousRound = rounds.length > 0 ? rounds[rounds.length - 1] : null;
  const previousDutiesByStudent = new Map<number, Set<number>>();
  if (previousRound) {
    for (const a of previousRound.assignments) {
      let set = previousDutiesByStudent.get(a.studentId);
      if (!set) {
        set = new Set<number>();
        previousDutiesByStudent.set(a.studentId, set);
      }
      set.add(a.dutyTypeId);
    }
  }

  const fairnessWeight = unassignedStudents.length + 1;
  const costs = unassignedStudents.map((s) => {
    const prevDuties = previousDutiesByStudent.get(s.id);
    return slots.map((dutyTypeId) => {
      const count = fairnessCountFor(fairnessMap, s.id, dutyTypeId);
      const repeatPenalty = prevDuties?.has(dutyTypeId) ? 1 : 0;
      return count * (count + 1) * fairnessWeight + repeatPenalty;
    });
  });

  const chosenSlots = solveMinCostAssignment(costs);
  return unassignedStudents.map((s, idx) => ({
    studentId: s.id,
    dutyTypeId: slots[chosenSlots[idx]],
  }));
}
