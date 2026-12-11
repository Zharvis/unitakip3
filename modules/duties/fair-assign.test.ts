import { describe, expect, test } from "vitest";
import type { DutyType } from "./duty-types-validation";
import { planFairDraftAssignments } from "./fair-assign";
import type {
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

  test("breaks equal fairness ties by avoiding the immediately preceding round and honors the selected fairness window", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const ada = student(10, "Ada", "A");
    const ben = student(20, "Ben", "B");
    const draftPlan = planMeta(50, "draft", null);

    const repeatTieRounds: PublishedRound[] = [
      {
        roundNumber: 1,
        plan: planMeta(1, "archived", "2026-10-01T10:00:00Z"),
        assignments: [
          { dutyTypeId: lo.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: ben.id },
        ],
      },
      {
        roundNumber: 2,
        plan: planMeta(2, "active", "2026-10-02T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: lo.id, studentId: ben.id },
        ],
      },
    ];

    expect(
      planFairDraftAssignments({
        rounds: repeatTieRounds,
        draft: { plan: draftPlan, assignments: [] },
        dutyTypes: [ab, lo],
        students: [ada, ben],
        window: "last10",
      }),
    ).toEqual([
      { studentId: ada.id, dutyTypeId: lo.id },
      { studentId: ben.id, dutyTypeId: ab.id },
    ]);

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
});
