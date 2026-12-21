import { describe, expect, test } from "vitest";
import type { DutyType } from "./duty-types-validation";
import { pickFairStudentForDuty, planFairDraftAssignments } from "./fair-assign";
import type {
  DraftRoundColumn,
  DutyAssignment,
  DutyPlanMeta,
  DutyPlanStudent,
  PublishedRound,
} from "./plans-model";

const dutyType = (
  id: number,
  name: string,
  code: string,
  position: number,
  retiredAt: string | null = null,
): DutyType => ({
  id,
  name,
  code,
  description: null,
  kind: "duty",
  areaId: 1,
  areaName: "General",
  areaPosition: 0,
  position,
  retiredAt,
});

const student = (
  id: number,
  firstName: string,
  lastName: string,
  isActive = true,
): DutyPlanStudent => ({
  id,
  firstName,
  lastName,
  isActive,
  groupIds: [],
});

const planMeta = (
  id: number,
  status: DutyPlanMeta["status"],
  publishedAt: string | null,
): DutyPlanMeta => ({
  id,
  publicId: `d${id}x2m8`,
  status,
  title: null,
  publishedAt,
  publishedBy: null,
  publishedByName: null,
  createdAt: publishedAt ?? "2026-10-01T08:00:00Z",
  updatedAt: publishedAt ?? "2026-10-01T08:00:00Z",
});

// Twelve published rounds (only #3..#12 in `last10`) plus Scheduled plans, two Duties, two
// Students. Each row places history so exactly one step of the fairness order decides.
type History = { round: number; dutyTypeId: number; studentId: number }[];
const AB = 1;
const LO = 2;
const ADA = 10;
const BEN = 20;
const historyRounds = (history: History): PublishedRound[] =>
  Array.from({ length: 12 }, (_, idx) => {
    const n = idx + 1;
    return {
      roundNumber: n,
      plan: planMeta(300 + n, n === 12 ? "active" : "archived", `2026-10-${String(n).padStart(2, "0")}T10:00:00Z`),
      assignments: history
        .filter((h) => h.round === n)
        .map(({ dutyTypeId, studentId }) => ({ dutyTypeId, studentId })),
    };
  });
const scheduledPlans = (history: History): DraftRoundColumn[] =>
  [...new Set(history.map((h) => h.round))].map((n) => ({
    plan: planMeta(400 + n, "planned", `2099-01-${String(n).padStart(2, "0")}T10:00:00Z`),
    assignments: history
      .filter((h) => h.round === n)
      .map(({ dutyTypeId, studentId }) => ({ dutyTypeId, studentId })),
  }));

/** mulberry32: a seeded `RandomSource`. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("planFairDraftAssignments", () => {
  test("assigns only unassigned active students to active duty types and handles empty cases", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const retired = dutyType(3, "Old", "OL", 2, "2026-10-10T00:00:00Z");

    const ada = student(10, "Ada", "A");
    const ben = student(20, "Ben", "B");
    const inactive = student(30, "Old", "Student", false);
    const draftPlan = planMeta(50, "draft", null);

    expect(
      planFairDraftAssignments({
        rounds: [],
        draft: { plan: draftPlan, assignments: [{ dutyTypeId: ab.id, studentId: ada.id }] },
        dutyTypes: [ab, lo, retired],
        students: [ada, ben, inactive],
        window: "last10",
      }),
    ).toEqual([{ studentId: ben.id, dutyTypeId: lo.id }]);

    expect(
      planFairDraftAssignments({
        rounds: [],
        draft: { plan: draftPlan, assignments: [] },
        dutyTypes: [retired],
        students: [ada, ben],
        window: "last10",
      }),
    ).toEqual([]);

    expect(
      planFairDraftAssignments({
        rounds: [],
        draft: {
          plan: draftPlan,
          assignments: [
            { dutyTypeId: ab.id, studentId: ada.id },
            { dutyTypeId: lo.id, studentId: ben.id },
          ],
        },
        dutyTypes: [ab, lo],
        students: [ada, ben, inactive],
        window: "last10",
      }),
    ).toEqual([]);
  });

  test("never slots a Rep and leaves Students holding one alone", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const floorRep = { ...dutyType(2, "Floor rep", "FR", 0), kind: "rep" as const, areaId: null, areaName: null, areaPosition: null };

    // Ada holds the Rep. Were the Rep a slot, it would tie with AB once Ben took AB, and win the tie
    // by coming first.
    expect(
      planFairDraftAssignments({
        rounds: [],
        draft: { plan: planMeta(50, "draft", null), assignments: [{ dutyTypeId: floorRep.id, studentId: 10 }] },
        dutyTypes: [floorRep, ab],
        students: [student(10, "Ada", "A"), student(20, "Ben", "B"), student(30, "Cy", "C")],
        window: "last10",
      }),
    ).toEqual([
      { studentId: 20, dutyTypeId: ab.id },
      { studentId: 30, dutyTypeId: ab.id },
    ]);
  });

  test("optimizes fairness counts globally with convex cost rather than greedy order", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const ada = student(10, "Ada", "A");
    const ben = student(20, "Ben", "B");
    const draftPlan = planMeta(50, "draft", null);

    // Greedy trap: Ada has 0/0, Ben has 0 AB / 3 LO -> must give Ben AB and Ada LO.
    const greedyTrapRounds: PublishedRound[] = [1, 2, 3].map((n) => ({
      roundNumber: n,
      plan: planMeta(n, n === 3 ? "active" : "archived", `2026-10-0${n}T10:00:00Z`),
      assignments: [{ dutyTypeId: lo.id, studentId: ben.id }],
    }));

    expect(
      planFairDraftAssignments({
        rounds: greedyTrapRounds,
        draft: { plan: draftPlan, assignments: [] },
        dutyTypes: [ab, lo],
        students: [ada, ben],
        window: "last10",
      }),
    ).toEqual([
      { studentId: ada.id, dutyTypeId: lo.id },
      { studentId: ben.id, dutyTypeId: ab.id },
    ]);

    // Convex fairness: prefer (1x, 1x) over (0x, 2x).
    const convexRounds: PublishedRound[] = [
      {
        roundNumber: 1,
        plan: planMeta(11, "archived", "2026-10-01T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: ben.id },
        ],
      },
      {
        roundNumber: 2,
        plan: planMeta(12, "archived", "2026-10-02T10:00:00Z"),
        assignments: [{ dutyTypeId: ab.id, studentId: ben.id }],
      },
      {
        roundNumber: 3,
        plan: planMeta(13, "active", "2026-10-03T10:00:00Z"),
        assignments: [{ dutyTypeId: lo.id, studentId: ben.id }],
      },
    ];

    expect(
      planFairDraftAssignments({
        rounds: convexRounds,
        draft: { plan: draftPlan, assignments: [] },
        dutyTypes: [ab, lo],
        students: [ada, ben],
        window: "last10",
      }),
    ).toEqual([
      { studentId: ada.id, dutyTypeId: ab.id },
      { studentId: ben.id, dutyTypeId: lo.id },
    ]);
  });

  test("honors the selected fairness window", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const ada = student(10, "Ada", "A");
    const ben = student(20, "Ben", "B");
    const draftPlan = planMeta(50, "draft", null);

    const windowRounds: PublishedRound[] = Array.from({ length: 12 }, (_, idx) => {
      const n = idx + 1;
      const assignments: DutyAssignment[] =
        n <= 2
          ? [
              { dutyTypeId: ab.id, studentId: ada.id },
              { dutyTypeId: lo.id, studentId: ben.id },
            ]
          : n === 12
            ? [
                { dutyTypeId: lo.id, studentId: ada.id },
                { dutyTypeId: ab.id, studentId: ben.id },
              ]
            : [];
      return {
        roundNumber: n,
        plan: planMeta(
          200 + n,
          n === 12 ? "active" : "archived",
          `2026-10-${String(n).padStart(2, "0")}T10:00:00Z`,
        ),
        assignments,
      };
    });

    expect(
      planFairDraftAssignments({
        rounds: windowRounds,
        draft: { plan: draftPlan, assignments: [] },
        dutyTypes: [ab, lo],
        students: [ada, ben],
        window: "last10",
      }),
    ).toEqual([
      { studentId: ada.id, dutyTypeId: ab.id },
      { studentId: ben.id, dutyTypeId: lo.id },
    ]);

    expect(
      planFairDraftAssignments({
        rounds: windowRounds,
        draft: { plan: draftPlan, assignments: [] },
        dutyTypes: [ab, lo],
        students: [ada, ben],
        window: "all",
      }),
    ).toEqual([
      { studentId: ada.id, dutyTypeId: lo.id },
      { studentId: ben.id, dutyTypeId: ab.id },
    ]);
  });

  test("fills 0-count duties first, ignores inactive draft holders in coverage, and balances headcounts within ±1", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const yk = dutyType(3, "Yemek", "YK", 2);

    const s1 = student(1, "S1", "A");
    const s2 = student(2, "S2", "B");
    const s3 = student(3, "S3", "C");
    const s4 = student(4, "S4", "D");
    const s5 = student(5, "S5", "E");
    const inactiveHolder = student(6, "Old", "Holder", false);
    const draftPlan = planMeta(50, "draft", null);

    const planned = planFairDraftAssignments({
      rounds: [],
      draft: {
        plan: draftPlan,
        assignments: [
          { dutyTypeId: ab.id, studentId: s1.id },
          { dutyTypeId: yk.id, studentId: inactiveHolder.id },
        ],
      },
      dutyTypes: [ab, lo, yk],
      students: [s1, s2, s3, s4, s5, inactiveHolder],
      window: "last10",
    });

    expect(planned.map((a) => a.studentId)).toEqual([s2.id, s3.id, s4.id, s5.id]);
    const counts = new Map<number, number>([
      [ab.id, 1],
      [lo.id, 0],
      [yk.id, 0],
    ]);
    for (const a of planned) {
      counts.set(a.dutyTypeId, (counts.get(a.dutyTypeId) ?? 0) + 1);
    }
    expect([...counts.values()].sort((a, b) => a - b)).toEqual([1, 2, 2]);
    expect(counts.get(lo.id)).toBeGreaterThanOrEqual(1);
    expect(counts.get(yk.id)).toBeGreaterThanOrEqual(1);
  });

  test.each<{ name: string; published: History; scheduled?: History; adaGets: number }>([
    {
      name: "equal counts go to whoever held that Duty longest ago, looking past the window",
      // Outside the window: Ada held AB in #2 and LO in #1; Ben held AB in #1 and LO in #2.
      published: [
        { round: 1, dutyTypeId: LO, studentId: ADA },
        { round: 1, dutyTypeId: AB, studentId: BEN },
        { round: 2, dutyTypeId: AB, studentId: ADA },
        { round: 2, dutyTypeId: LO, studentId: BEN },
      ],
      adaGets: LO,
    },
    {
      name: "never comes before held long ago",
      // Outside the window: Ada held AB, Ben held LO; neither ever held the other.
      published: [
        { round: 1, dutyTypeId: AB, studentId: ADA },
        { round: 1, dutyTypeId: LO, studentId: BEN },
      ],
      adaGets: LO,
    },
    {
      name: "recency never overrides a strictly lower count",
      // Ada held AB once, in the latest round; Ben held it twice, long ago. Nobody held LO.
      published: [
        { round: 3, dutyTypeId: AB, studentId: BEN },
        { round: 4, dutyTypeId: AB, studentId: BEN },
        { round: 12, dutyTypeId: AB, studentId: ADA },
      ],
      adaGets: AB,
    },
    {
      name: "Scheduled plans count, and count as the most recent",
      // Ada held AB in the latest published round, Ben in a Scheduled plan: equal counts, Ben's later.
      published: [{ round: 12, dutyTypeId: AB, studentId: ADA }],
      scheduled: [{ round: 1, dutyTypeId: AB, studentId: BEN }],
      adaGets: AB,
    },
  ])("$name", ({ published, scheduled = [], adaGets }) => {
    const planned = planFairDraftAssignments({
      rounds: historyRounds(published),
      planned: scheduledPlans(scheduled),
      draft: { plan: planMeta(50, "draft", null), assignments: [] },
      dutyTypes: [dutyType(AB, "Abwasch", "AB", 0), dutyType(LO, "Lounge", "LO", 1)],
      students: [student(ADA, "Ada", "A"), student(BEN, "Ben", "B")],
      window: "last10",
    });
    expect(planned).toEqual([
      { studentId: ADA, dutyTypeId: adaGets },
      { studentId: BEN, dutyTypeId: adaGets === AB ? LO : AB },
    ]);
  });

  test("breaks remaining ties with the random source: one seed reproduces, different seeds can differ", () => {
    const run = (seed: number) =>
      planFairDraftAssignments({
        rounds: [],
        draft: { plan: planMeta(50, "draft", null), assignments: [] },
        dutyTypes: [dutyType(AB, "Abwasch", "AB", 0), dutyType(LO, "Lounge", "LO", 1)],
        students: [student(ADA, "Ada", "A"), student(BEN, "Ben", "B")],
        window: "last10",
        random: seeded(seed),
      });

    expect(run(7)).toEqual(run(7));
    const adaDuties = new Set(Array.from({ length: 10 }, (_, seed) => run(seed).find((a) => a.studentId === ADA)?.dutyTypeId));
    expect(adaDuties).toEqual(new Set([AB, LO]));
  });
});

describe("pickFairStudentForDuty", () => {
  const CY = 30;
  const types = [dutyType(AB, "Abwasch", "AB", 0), dutyType(LO, "Lounge", "LO", 1)];
  const pick = (input: { published?: History; scheduled?: History; draft?: DutyAssignment[]; students?: DutyPlanStudent[]; seed?: number }) =>
    pickFairStudentForDuty({
      rounds: historyRounds(input.published ?? []),
      planned: scheduledPlans(input.scheduled ?? []),
      draft: { plan: planMeta(50, "draft", null), assignments: input.draft ?? [] },
      dutyTypes: types,
      students: input.students ?? [student(ADA, "Ada", "A"), student(BEN, "Ben", "B")],
      window: "last10",
      dutyTypeId: AB,
      random: seeded(input.seed ?? 1),
    });

  test.each<{ name: string; published: History; scheduled?: History; picked: number }>([
    {
      name: "the fewest times on that Duty type in the window first",
      published: [
        { round: 11, dutyTypeId: AB, studentId: ADA },
        { round: 12, dutyTypeId: AB, studentId: ADA },
        { round: 12, dutyTypeId: LO, studentId: BEN },
        { round: 11, dutyTypeId: LO, studentId: BEN },
        { round: 10, dutyTypeId: AB, studentId: BEN },
      ],
      picked: BEN,
    },
    {
      name: "equal counts go to whoever held it longest ago, looking past the window",
      published: [
        { round: 1, dutyTypeId: AB, studentId: BEN },
        { round: 2, dutyTypeId: AB, studentId: ADA },
      ],
      picked: BEN,
    },
    {
      name: "never comes before held long ago",
      published: [{ round: 1, dutyTypeId: AB, studentId: ADA }],
      picked: BEN,
    },
    {
      name: "recency never overrides a strictly lower count",
      published: [
        { round: 3, dutyTypeId: AB, studentId: BEN },
        { round: 4, dutyTypeId: AB, studentId: BEN },
        { round: 12, dutyTypeId: AB, studentId: ADA },
      ],
      picked: ADA,
    },
    {
      name: "Scheduled plans count, and count as the most recent",
      published: [{ round: 12, dutyTypeId: AB, studentId: ADA }],
      scheduled: [{ round: 1, dutyTypeId: AB, studentId: BEN }],
      picked: ADA,
    },
  ])("$name", ({ published, scheduled, picked }) => {
    expect(pick({ published, scheduled })).toEqual({ studentId: picked, dutyTypeId: AB });
  });

  test("picks only active Students with no Duty in the draft, and nobody once all have one", () => {
    const students = [student(ADA, "Ada", "A"), student(BEN, "Ben", "B"), student(CY, "Cy", "C", false)];
    // Ben is the fairest by history but already holds LO; Cy never held AB but is inactive.
    const published: History = [{ round: 12, dutyTypeId: AB, studentId: ADA }];
    expect(pick({ published, students, draft: [{ dutyTypeId: LO, studentId: BEN }] })).toEqual({
      studentId: ADA,
      dutyTypeId: AB,
    });
    expect(
      pick({
        students,
        draft: [
          { dutyTypeId: LO, studentId: BEN },
          { dutyTypeId: AB, studentId: ADA },
        ],
      }),
    ).toBeNull();
  });

  test("never picks for a Rep, and skips Students holding one", () => {
    const floorRep = { ...dutyType(3, "Floor rep", "FR", 0), kind: "rep" as const, areaId: null, areaName: null, areaPosition: null };
    const withRep = (dutyTypeId: number, draft: DutyAssignment[]) =>
      pickFairStudentForDuty({
        rounds: historyRounds([{ round: 12, dutyTypeId: AB, studentId: ADA }]),
        draft: { plan: planMeta(50, "draft", null), assignments: draft },
        dutyTypes: [...types, floorRep],
        students: [student(ADA, "Ada", "A"), student(BEN, "Ben", "B")],
        window: "last10",
        dutyTypeId,
        random: seeded(1),
      });

    expect(withRep(floorRep.id, [])).toBeNull();
    // Ben is fairest for AB but holds the Rep.
    expect(withRep(AB, [{ dutyTypeId: floorRep.id, studentId: BEN }])).toEqual({ studentId: ADA, dutyTypeId: AB });
  });

  test("breaks remaining ties with the random source: one seed reproduces, different seeds can differ", () => {
    const students = [student(ADA, "Ada", "A"), student(BEN, "Ben", "B"), student(CY, "Cy", "C")];
    // Cy held AB last plan, so the tie is between Ada and Ben only.
    const published: History = [{ round: 12, dutyTypeId: AB, studentId: CY }];
    expect(pick({ published, students, seed: 7 })).toEqual(pick({ published, students, seed: 7 }));
    const picked = new Set(Array.from({ length: 10 }, (_, seed) => pick({ published, students, seed })?.studentId));
    expect(picked).toEqual(new Set([ADA, BEN]));
  });
});
