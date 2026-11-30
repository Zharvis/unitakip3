// Pure, client-safe Fairness Tally heatmap view-model for Staff Duties (Spec #147, Ticket #151).
import { activeDutyTypes, type DutyType } from "./duty-types-validation";
import type { DutyPlanStudent } from "./plans-model";
import {
  matchesDutiesFilter,
  type DraftRoundColumn,
  type DutiesFilter,
  type PublishedRound,
} from "./spreadsheet-model";

export type FairnessWindow = "last10" | "last20" | "all";

export const DEFAULT_FAIRNESS_WINDOW: FairnessWindow = "last10";

export type FairnessHeatTier = "neutral" | 0 | 1 | 2 | 3 | 4;

export type FairnessSortTarget =
  | { kind: "duty"; dutyTypeId: number }
  | { kind: "total" };

export type FairnessSortDirection = "asc" | "desc";

export type FairnessSort = {
  target: FairnessSortTarget;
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

export type FairnessTallyModel = {
  window: FairnessWindow;
  columns: readonly FairnessColumn[];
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

function sameSortTarget(a: FairnessSortTarget, b: FairnessSortTarget): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "duty" && b.kind === "duty") return a.dutyTypeId === b.dutyTypeId;
  return true;
}

/**
 * Clickable column sort cycle:
 * - Unsorted or different column -> fewest first (`asc`)
 * - Same column `asc` -> most first (`desc`)
 * - Same column `desc` -> `null` (reset to default alphabetical)
 */
export function nextFairnessSort(
  current: FairnessSort,
  clicked: FairnessSortTarget,
): FairnessSort {
  if (!current || !sameSortTarget(current.target, clicked)) {
    return { target: clicked, direction: "asc" };
  }
  if (current.direction === "asc") {
    return { target: clicked, direction: "desc" };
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

  const activeTypes = activeDutyTypes(dutyTypes);
  const selectedRounds = selectFairnessRounds(rounds, window);
  const countsByStudent = buildStudentFairnessMap({ rounds, draft, dutyTypes, window });

  const activeRound = rounds.find((r) => r.plan.status === "active") ?? null;
  const activeAssignedStudents = new Set((activeRound?.assignments ?? []).map((a) => a.studentId));
  const draftAssignedStudents = new Set((draft?.assignments ?? []).map((a) => a.studentId));
  const targetAssignedStudents = draft ? draftAssignedStudents : activeAssignedStudents;

  let activeStudentCount = 0;
  let hiddenInactiveCount = 0;
  const eligible: { student: DutyPlanStudent; isFlaggedInactive: boolean }[] = [];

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

  const filtered = eligible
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
    if (sort.target.kind === "total") {
      unsortedRows.sort(
        (a, b) => (a.total - b.total) * dir || compareNames(a.student, b.student),
      );
    } else {
      const targetDutyId = sort.target.dutyTypeId;
      const sortColIndex = columns.findIndex((c) => c.dutyType.id === targetDutyId);
      if (sortColIndex !== -1) {
        unsortedRows.sort(
          (a, b) =>
            (a.cells[sortColIndex].count - b.cells[sortColIndex].count) * dir ||
            compareNames(a.student, b.student),
        );
      }
    }
  }

  const rows: FairnessRow[] = unsortedRows.map((row, idx) => ({
    rowNumber: idx + 1,
    ...row,
  }));

  return {
    window,
    columns,
    rows,
    totalPublishedRounds: rounds.length,
    includedPublishedRounds: selectedRounds.length,
    includesDraft: draft !== null,
    activeStudentCount,
    hiddenInactiveCount,
  };
}
