// Pure minimum-cost fair-assign solver for unassigned active Students on an open Draft Duty plan.
// Imported only on the server by `modules/duties/plans.ts` (and its unit tests) so the Hungarian
// assignment solver stays out of the client bundle.
import { rotatingDutyTypes, type DutyType } from "./duty-types-validation";
import type {
  DraftRoundColumn,
  DutyAssignment,
  DutyPlanStudent,
  FairnessWindow,
  PublishedRound,
} from "./plans-model";
import { buildStudentFairnessMap, fairnessCountFor } from "./workspace-model";

/** Returns a number in [0, 1), like `Math.random`. Tests pass a seeded one. */
export type RandomSource = () => number;

export type FairAssignInput = {
  /** Published plans, oldest first (`#1..#N`). */
  rounds: readonly PublishedRound[];
  /** Scheduled plans (ADR 0018): counted like the Fairness tally does, and as the most recent. */
  planned?: readonly DraftRoundColumn[];
  draft: DraftRoundColumn;
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  window: FairnessWindow;
  random?: RandomSource;
};

/** Where a Student stands for one Duty type in the fairness order. */
export type FairnessStanding = {
  /** Times on that Duty type in the Fairness window, Scheduled plans included. */
  count: number;
  /** Plans since they last held it, over all plans (0 = the most recent); `Infinity` for never. */
  plansSince: number;
};

/**
 * The fairness order (docs/modules/duties.md, Fairness): fewest times on the Duty type in the
 * window first, then longest since they last held it ("never" first). Returns < 0 when `a` is
 * fairer; 0 means tied, which callers break at random.
 */
export function compareFairness(a: FairnessStanding, b: FairnessStanding): number {
  if (a.count !== b.count) return a.count - b.count;
  if (a.plansSince === b.plansSince) return 0;
  return a.plansSince > b.plansSince ? -1 : 1;
}

/**
 * Builds the lookup behind the fairness order from exactly what the Fairness tally counts:
 * published plans in the window plus Scheduled plans (the draft itself is not history).
 */
export function fairnessStandings(
  input: Pick<FairAssignInput, "rounds" | "planned" | "dutyTypes" | "window">,
): (studentId: number, dutyTypeId: number) => FairnessStanding {
  const { rounds, planned = [], dutyTypes, window } = input;
  const fairnessMap = buildStudentFairnessMap({ rounds, planned, draft: null, dutyTypes, window });

  const timeline = [...rounds, ...sortByPublishTime(planned)];
  const lastHeld = new Map<string, number>();
  timeline.forEach((round, idx) => {
    for (const a of round.assignments) lastHeld.set(`${a.studentId}:${a.dutyTypeId}`, idx);
  });

  return (studentId, dutyTypeId) => {
    const last = lastHeld.get(`${studentId}:${dutyTypeId}`);
    return {
      count: fairnessCountFor(fairnessMap, studentId, dutyTypeId),
      plansSince: last === undefined ? Infinity : timeline.length - 1 - last,
    };
  };
}

function sortByPublishTime(planned: readonly DraftRoundColumn[]): DraftRoundColumn[] {
  return [...planned].sort(
    (a, b) => Date.parse(a.plan.publishedAt ?? "") - Date.parse(b.plan.publishedAt ?? "") || a.plan.id - b.plan.id,
  );
}

/**
 * The per-Duty pick behind Coverage's **+** (docs/modules/duties.md, Per Duty): the one active
 * Student with no Duty in `draft` who is fairest for `dutyTypeId`, ties broken by `random`.
 * A Student holding any assignment, a Rep included, counts as having a Duty. Returns null when
 * every active Student already has a Duty or the Duty type isn't an active Duty (retired, or a Rep).
 */
export function pickFairStudentForDuty(input: FairAssignInput & { dutyTypeId: number }): DutyAssignment | null {
  const { draft, dutyTypes, students, dutyTypeId, random = Math.random } = input;
  if (!rotatingDutyTypes(dutyTypes).some((d) => d.id === dutyTypeId)) return null;

  const assignedStudentIds = new Set(draft.assignments.map((a) => a.studentId));
  const candidates = students.filter((s) => s.isActive && !assignedStudentIds.has(s.id));
  if (candidates.length === 0) return null;

  const standing = fairnessStandings(input);
  let best: DutyPlanStudent[] = [];
  let bestStanding: FairnessStanding | null = null;
  for (const s of candidates) {
    const st = standing(s.id, dutyTypeId);
    const cmp = bestStanding === null ? -1 : compareFairness(st, bestStanding);
    if (cmp < 0) {
      best = [s];
      bestStanding = st;
    } else if (cmp === 0) {
      best.push(s);
    }
  }
  const chosen = best[Math.floor(random() * best.length)];
  return { studentId: chosen.id, dutyTypeId };
}

/** Fisher-Yates shuffle into a new array. */
function shuffled<T>(items: readonly T[], random: RandomSource): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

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
 * Allocates one slot per unassigned Student, filling the active Duty types with the lowest live
 * draft coverage first, then solves minimum-cost assignment by the fairness order. Costs are
 * lexicographic: the convex count term (count × (count + 1), so repeats weigh more than
 * proportionally) dominates the recency term, and remaining ties fall to the shuffled order of
 * Students and slots. Already-assigned (a Rep counts) and inactive Students, retired Duty types and
 * Reps are untouched: a Rep is never a slot.
 */
export function planFairDraftAssignments(input: FairAssignInput): DutyAssignment[] {
  const { draft, dutyTypes, students, random = Math.random } = input;
  const activeTypes = rotatingDutyTypes(dutyTypes);
  if (activeTypes.length === 0) return [];

  const assignedStudentIds = new Set(draft.assignments.map((a) => a.studentId));
  const activeStudentIds = new Set<number>();
  const unassignedStudents: DutyPlanStudent[] = [];
  for (const s of students) {
    if (!s.isActive) continue;
    activeStudentIds.add(s.id);
    if (!assignedStudentIds.has(s.id)) unassignedStudents.push(s);
  }
  if (unassignedStudents.length === 0) return [];

  // Start from current live coverage of active Students on each active Duty type.
  const coverageCounts = new Map<number, number>(activeTypes.map((d) => [d.id, 0]));
  for (const a of draft.assignments) {
    if (!activeStudentIds.has(a.studentId)) continue;
    const current = coverageCounts.get(a.dutyTypeId);
    if (current !== undefined) coverageCounts.set(a.dutyTypeId, current + 1);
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

  const standing = fairnessStandings(input);
  const plansTotal = input.rounds.length + (input.planned?.length ?? 0);

  // Randomness enters only through the order the solver sees, so it settles exact ties alone.
  const rows = shuffled(unassignedStudents, random);
  const cols = shuffled(slots, random);

  // Recency cost per cell is 0 (never) .. plansTotal (held in the most recent plan); the count
  // weight exceeds any sum of them, so no recency ever overrides a strictly lower count.
  const countWeight = rows.length * plansTotal + 1;
  const costs = rows.map((s) =>
    cols.map((dutyTypeId) => {
      const { count, plansSince } = standing(s.id, dutyTypeId);
      const recencyCost = plansSince === Infinity ? 0 : plansTotal - plansSince;
      return count * (count + 1) * countWeight + recencyCost;
    }),
  );

  const chosen = solveMinCostAssignment(costs);
  return rows
    .map((s, idx) => ({ studentId: s.id, dutyTypeId: cols[chosen[idx]] }))
    .sort((a, b) => a.studentId - b.studentId);
}
