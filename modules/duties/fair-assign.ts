// Pure minimum-cost fair-assign solver for unassigned active Students on an open Draft Duty plan.
// Imported only on the server by `modules/duties/plans.ts` (and its unit tests) so the Hungarian
// assignment solver stays out of the client bundle.
import { activeDutyTypes, type DutyType } from "./duty-types-validation";
import type {
  DraftRoundColumn,
  DutyAssignment,
  DutyPlanStudent,
  FairnessWindow,
  PublishedRound,
} from "./plans-model";
import { buildStudentFairnessMap, fairnessCountFor } from "./workspace-model";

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
