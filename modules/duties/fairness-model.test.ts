import { describe, expect, test } from "vitest";
import type { DutyType } from "./duty-types-validation";
import type { DutyAssignment, DutyPlanMeta, DutyPlanStudent } from "./plans-model";
import type { PublishedRound } from "./spreadsheet-model";
import {
  DEFAULT_FAIRNESS_WINDOW,
  buildFairnessTally,
  buildStudentFairnessMap,
  fairnessCountFor,
  nextFairnessSort,
  planFairDraftAssignments,
} from "./fairness-model";

const dutyType = (
  id: number,
  name: string,
  code: string,
  position: number,
  retiredAt: string | null = null,
  area: { areaId: number; areaName: string; areaPosition?: number } = { areaId: 1, areaName: "General" },
): DutyType => ({
  id,
  name,
  code,
  description: null,
  areaId: area.areaId,
  areaName: area.areaName,
  areaPosition: area.areaPosition ?? 0,
  position,
  retiredAt,
});

const student = (
  id: number,
  firstName: string,
  lastName: string,
  options: { isActive?: boolean; groupIds?: number[] } = {},
): DutyPlanStudent => ({
  id,
  firstName,
  lastName,
  isActive: options.isActive ?? true,
  groupIds: options.groupIds ?? [],
});

const planMeta = (
  id: number,
  status: DutyPlanMeta["status"],
  publishedAt: string | null,
  title: string | null = null,
): DutyPlanMeta => ({
  id,
  status,
  title,
  publishedAt,
  publishedBy: null,
  publishedByName: null,
  createdAt: publishedAt ?? "2026-10-01T08:00:00Z",
  updatedAt: publishedAt ?? "2026-10-01T08:00:00Z",
});

const compareNames = (a: DutyPlanStudent, b: DutyPlanStudent) =>
  `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "en");
const formatFullName = (s: DutyPlanStudent) => `${s.firstName} ${s.lastName}`;

const defaultFilter = {
  groupId: null,
  search: "",
  unassignedOnly: false,
  showInactive: false,
};

describe("buildFairnessTally", () => {
  test("slices last10 / last20 / all windows newest-first, counts active duties only, omits retired types, and sums Total", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const retired = dutyType(3, "Old Stove", "OS", 2, "2026-10-15T10:00:00Z");

    const ada = student(10, "Ada", "A");
    const ben = student(20, "Ben", "B");

    // 25 published rounds (#1..#24 archived, #25 active):
    // - Rounds #1..#5: Ada has AB (only visible in "all")
    // - Rounds #6..#15: Ada has LO (visible in "last20" and "all")
    // - Rounds #16..#25 (last 10): Ada has AB in #16..#18 (3x), Ben has AB in #19 (1x) + LO in #20..#21 (2x)
    // - Round #25 also assigns retired OS to Ada (must be omitted from columns AND Total)
    const rounds: PublishedRound[] = Array.from({ length: 25 }, (_, idx) => {
      const roundNumber = idx + 1;
      const status = roundNumber === 25 ? "active" : "archived";
      const assignments: DutyAssignment[] = [];
      if (roundNumber <= 5) {
        assignments.push({ dutyTypeId: ab.id, studentId: ada.id });
      } else if (roundNumber <= 15) {
        assignments.push({ dutyTypeId: lo.id, studentId: ada.id });
      } else if (roundNumber <= 18) {
        assignments.push({ dutyTypeId: ab.id, studentId: ada.id });
      } else if (roundNumber === 19) {
        assignments.push({ dutyTypeId: ab.id, studentId: ben.id });
      } else if (roundNumber === 20 || roundNumber === 21) {
        assignments.push({ dutyTypeId: lo.id, studentId: ben.id });
      }
      if (roundNumber === 25) {
        assignments.push({ dutyTypeId: retired.id, studentId: ada.id });
      }
      return {
        roundNumber,
        plan: planMeta(100 + roundNumber, status, `2026-11-${String(roundNumber).padStart(2, "0")}T10:00:00Z`),
        assignments,
      };
    });

    expect(DEFAULT_FAIRNESS_WINDOW).toBe("last10");

    const last10 = buildFairnessTally({
      rounds,
      dutyTypes: [ab, lo, retired],
      students: [ben, ada],
      filter: defaultFilter,
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "en",
    });

    expect(last10.columns.map((c) => c.dutyType.code)).toEqual(["AB", "LO"]);
    expect(last10.includedPublishedRounds).toBe(10);
    expect(last10.totalPublishedRounds).toBe(25);
    expect(last10.includesDraft).toBe(false);
    expect(last10.rows.map((r) => [r.student.firstName, r.cells.map((c) => c.count), r.total])).toEqual([
      ["Ada", [3, 0], 3],
      ["Ben", [1, 2], 3],
    ]);

    const last20 = buildFairnessTally({
      rounds,
      dutyTypes: [ab, lo, retired],
      students: [ben, ada],
      filter: defaultFilter,
      window: "last20",
      sort: null,
      compareNames,
      formatFullName,
      locale: "en",
    });
    expect(last20.includedPublishedRounds).toBe(20);
    expect(last20.rows.map((r) => [r.student.firstName, r.cells.map((c) => c.count), r.total])).toEqual([
      ["Ada", [3, 10], 13],
      ["Ben", [1, 2], 3],
    ]);

    const all = buildFairnessTally({
      rounds,
      dutyTypes: [ab, lo, retired],
      students: [ben, ada],
      filter: defaultFilter,
      window: "all",
      sort: null,
      compareNames,
      formatFullName,
      locale: "en",
    });
    expect(all.includedPublishedRounds).toBe(25);
    expect(all.rows.map((r) => [r.student.firstName, r.cells.map((c) => c.count), r.total])).toEqual([
      ["Ada", [8, 10], 18],
      ["Ben", [1, 2], 3],
    ]);
  });

  test("live-includes open draft assignments in counts, Total, and standalone student fairness lookup for the draft picker", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const retired = dutyType(3, "Retired", "RT", 2, "2026-10-01T10:00:00Z");

    const ada = student(10, "Ada", "A");
    const ben = student(20, "Ben", "B");

    const rounds: PublishedRound[] = Array.from({ length: 12 }, (_, idx) => ({
      roundNumber: idx + 1,
      plan: planMeta(
        100 + idx + 1,
        idx === 11 ? "active" : "archived",
        `2026-11-${String(idx + 1).padStart(2, "0")}T10:00:00Z`,
      ),
      // Ada has AB in #1 (outside last10) and #12 (inside last10).
      assignments:
        idx === 0 || idx === 11 ? [{ dutyTypeId: ab.id, studentId: ada.id }] : [],
    }));

    const draft = {
      plan: planMeta(999, "draft", null, "Next"),
      assignments: [
        { dutyTypeId: ab.id, studentId: ada.id },
        { dutyTypeId: lo.id, studentId: ada.id },
        { dutyTypeId: retired.id, studentId: ben.id },
      ],
    };

    const withDraft = buildFairnessTally({
      rounds,
      draft,
      dutyTypes: [ab, lo, retired],
      students: [ada, ben],
      filter: defaultFilter,
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "en",
    });

    expect(withDraft.includesDraft).toBe(true);
    expect(withDraft.includedPublishedRounds).toBe(10);
    // Ada: 1 from #12 + 1 from draft for AB (= 2), 1 from draft for LO (= 1), Total = 3.
    // Ben: retired draft assignment ignored -> [0, 0], Total = 0.
    expect(withDraft.rows.map((r) => [r.student.firstName, r.cells.map((c) => c.count), r.total])).toEqual([
      ["Ada", [2, 1], 3],
      ["Ben", [0, 0], 0],
    ]);

    // Standalone lookup helper matches the exact same window + live draft counts for #152.
    const lookupLast10 = buildStudentFairnessMap({
      rounds,
      draft,
      dutyTypes: [ab, lo, retired],
      window: "last10",
    });
    expect(fairnessCountFor(lookupLast10, ada.id, ab.id)).toBe(2);
    expect(fairnessCountFor(lookupLast10, ada.id, lo.id)).toBe(1);
    expect(fairnessCountFor(lookupLast10, ben.id, ab.id)).toBe(0);
    expect(fairnessCountFor(lookupLast10, ben.id, retired.id)).toBe(0);
    expect(fairnessCountFor(lookupLast10, 9999, ab.id)).toBe(0);

    const lookupAll = buildStudentFairnessMap({
      rounds,
      draft,
      dutyTypes: [ab, lo, retired],
      window: "all",
    });
    expect(fairnessCountFor(lookupAll, ada.id, ab.id)).toBe(3);

    // Works cleanly for a first-ever draft with zero published rounds.
    const draftOnly = buildFairnessTally({
      rounds: [],
      draft,
      dutyTypes: [ab, lo, retired],
      students: [ada, ben],
      filter: defaultFilter,
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "en",
    });
    expect(draftOnly.includedPublishedRounds).toBe(0);
    expect(draftOnly.includesDraft).toBe(true);
    expect(draftOnly.rows.map((r) => [r.student.firstName, r.cells.map((c) => c.count), r.total])).toEqual([
      ["Ada", [1, 1], 2],
      ["Ben", [0, 0], 0],
    ]);
  });

  test("computes per-column min→max heat tiers across visible active students, keeps ties and inactive rows neutral, and stays neutral with zero visible active students", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const yk = dutyType(3, "Yemekhane", "YK", 2);

    const s0 = student(1, "A", "Zero");
    const s1 = student(2, "B", "One");
    const s2 = student(3, "C", "Two");
    const s3 = student(4, "D", "Three");
    const s4 = student(5, "E", "Four");
    // Inactive student with extreme count (8x AB) must NOT skew active students' min/max!
    const inactiveHeavy = student(6, "F", "Former", { isActive: false });

    // Build 8 rounds so inactiveHeavy gets 8x AB, while active students get:
    // AB: s0=0, s1=1, s2=2, s3=3, s4=4  -> min 0, max 4 -> tiers 0,1,2,3,4
    // LO: all active students = 1       -> min 1, max 1 -> all neutral
    // YK: s0=0, s1=2, s2=0, s3=2, s4=0  -> min 0, max 2 -> tiers 0,4,0,4,0
    const rounds: PublishedRound[] = Array.from({ length: 8 }, (_, idx) => {
      const r = idx + 1;
      const assignments: DutyAssignment[] = [{ dutyTypeId: ab.id, studentId: inactiveHeavy.id }];
      if (r <= 1) assignments.push({ dutyTypeId: ab.id, studentId: s1.id });
      if (r <= 2) assignments.push({ dutyTypeId: ab.id, studentId: s2.id });
      if (r <= 3) assignments.push({ dutyTypeId: ab.id, studentId: s3.id });
      if (r <= 4) assignments.push({ dutyTypeId: ab.id, studentId: s4.id });
      if (r === 1) {
        for (const s of [s0, s1, s2, s3, s4]) {
          assignments.push({ dutyTypeId: lo.id, studentId: s.id });
        }
      }
      if (r <= 2) {
        assignments.push({ dutyTypeId: yk.id, studentId: s1.id });
        assignments.push({ dutyTypeId: yk.id, studentId: s3.id });
      }
      return {
        roundNumber: r,
        plan: planMeta(
          200 + r,
          r === 8 ? "active" : "archived",
          `2026-11-${String(r).padStart(2, "0")}T10:00:00Z`,
        ),
        assignments,
      };
    });

    const tally = buildFairnessTally({
      rounds,
      dutyTypes: [ab, lo, yk],
      students: [s0, s1, s2, s3, s4, inactiveHeavy],
      filter: { ...defaultFilter, showInactive: true },
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "en",
    });

    expect(tally.columns.map((c) => [c.dutyType.code, c.min, c.max])).toEqual([
      ["AB", 0, 4],
      ["LO", 1, 1],
      ["YK", 0, 2],
    ]);

    // AB column tiers for active students A..E: 0, 1, 2, 3, 4; inactive F stays neutral despite count 8.
    expect(tally.rows.map((r) => [r.student.firstName, r.cells[0].count, r.cells[0].heatTier, r.cells[0].heatRatio])).toEqual([
      ["A", 0, 0, 0],
      ["B", 1, 1, 0.25],
      ["C", 2, 2, 0.5],
      ["D", 3, 3, 0.75],
      ["E", 4, 4, 1],
      ["F", 8, "neutral", null],
    ]);

    // LO column: tied (min === max === 1) -> every cell neutral.
    expect(tally.rows.every((r) => r.cells[1].heatTier === "neutral" && r.cells[1].heatRatio === null)).toBe(true);

    // YK column: min 0, max 2 -> 0 gets tier 0, 2 gets tier 4, inactive gets neutral.
    expect(tally.rows.map((r) => [r.student.firstName, r.cells[2].heatTier])).toEqual([
      ["A", 0],
      ["B", 4],
      ["C", 0],
      ["D", 4],
      ["E", 0],
      ["F", "neutral"],
    ]);

    // When zero active students are visible (only inactive student matches search), all columns & cells are neutral.
    const onlyInactive = buildFairnessTally({
      rounds,
      dutyTypes: [ab, lo, yk],
      students: [s0, s1, s2, s3, s4, inactiveHeavy],
      filter: { groupId: null, search: "Former", unassignedOnly: false, showInactive: true },
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "en",
    });
    expect(onlyInactive.rows).toHaveLength(1);
    expect(onlyInactive.columns.every((c) => c.min === null && c.max === null)).toBe(true);
    expect(onlyInactive.rows[0].cells.every((c) => c.heatTier === "neutral" && c.heatRatio === null)).toBe(true);
  });

  test("cycles clickable Duty column sort (asc -> desc -> alphabetical reset) and breaks ties alphabetically", () => {
    const duty1 = 1;
    const duty2 = 2;

    const s1 = nextFairnessSort(null, duty1);
    expect(s1).toEqual({ dutyTypeId: duty1, direction: "asc" });
    const s2 = nextFairnessSort(s1, duty1);
    expect(s2).toEqual({ dutyTypeId: duty1, direction: "desc" });
    const s3 = nextFairnessSort(s2, duty1);
    expect(s3).toBeNull();
    // Clicking a different Duty column resets immediately to asc for the new column.
    expect(nextFairnessSort(s2, duty2)).toEqual({ dutyTypeId: duty2, direction: "asc" });

    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);

    const ada = student(1, "Ada", "A"); // AB: 2, LO: 0, Total: 2
    const ben = student(2, "Ben", "B"); // AB: 0, LO: 3, Total: 3
    const cy = student(3, "Cy", "C");   // AB: 0, LO: 1, Total: 1
    const dana = student(4, "Dana", "D"); // AB: 1, LO: 0, Total: 1

    const rounds: PublishedRound[] = [
      {
        roundNumber: 1,
        plan: planMeta(101, "archived", "2026-11-01T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: lo.id, studentId: ben.id },
          { dutyTypeId: lo.id, studentId: cy.id },
        ],
      },
      {
        roundNumber: 2,
        plan: planMeta(102, "archived", "2026-11-02T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: dana.id },
          { dutyTypeId: lo.id, studentId: ben.id },
        ],
      },
      {
        roundNumber: 3,
        plan: planMeta(103, "active", "2026-11-03T10:00:00Z"),
        assignments: [{ dutyTypeId: lo.id, studentId: ben.id }],
      },
    ];

    const base = {
      rounds,
      dutyTypes: [ab, lo],
      students: [dana, ben, ada, cy],
      filter: defaultFilter,
      window: "last10" as const,
      compareNames,
      formatFullName,
      locale: "en",
    };

    // Default alphabetical
    expect(buildFairnessTally({ ...base, sort: null }).rows.map((r) => r.student.firstName)).toEqual([
      "Ada",
      "Ben",
      "Cy",
      "Dana",
    ]);

    // Sort AB asc: Ben (0), Cy (0) [alphabetical tie-break], Dana (1), Ada (2)
    const abAsc = buildFairnessTally({
      ...base,
      sort: { dutyTypeId: ab.id, direction: "asc" },
    });
    expect(abAsc.rows.map((r) => [r.rowNumber, r.student.firstName, r.cells[0].count])).toEqual([
      [1, "Ben", 0],
      [2, "Cy", 0],
      [3, "Dana", 1],
      [4, "Ada", 2],
    ]);

    // Sort AB desc: Ada (2), Dana (1), Ben (0), Cy (0) [alphabetical tie-break]
    const abDesc = buildFairnessTally({
      ...base,
      sort: { dutyTypeId: ab.id, direction: "desc" },
    });
    expect(abDesc.rows.map((r) => [r.student.firstName, r.cells[0].count])).toEqual([
      ["Ada", 2],
      ["Dana", 1],
      ["Ben", 0],
      ["Cy", 0],
    ]);

    // Sorting by a retired/unknown dutyTypeId falls back cleanly to alphabetical order.
    const unknownDuty = buildFairnessTally({
      ...base,
      sort: { dutyTypeId: 999, direction: "asc" },
    });
    expect(unknownDuty.rows.map((r) => r.student.firstName)).toEqual(["Ada", "Ben", "Cy", "Dana"]);
  });

  test("applies shared Group/Club, Turkish search, unassigned-only, and showInactive filters and computes heat over visible active students only", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);

    const ilayda = student(1, "İlayda", "Şahin", { groupIds: [10] }); // Group 10, AB: 1 (active plan)
    const ben = student(2, "Ben", "Group10", { groupIds: [10] });     // Group 10, AB: 3 (not on active plan)
    const outside = student(3, "Cy", "Other", { groupIds: [20] });    // Group 20, AB: 0 (extreme low outside Group 10)
    const inactiveHist = student(4, "Dana", "Hist", { isActive: false, groupIds: [10] });
    const inactiveActive = student(5, "Ece", "Stuck", { isActive: false, groupIds: [10] });

    const rounds: PublishedRound[] = [
      {
        roundNumber: 1,
        plan: planMeta(101, "archived", "2026-11-01T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ben.id },
          { dutyTypeId: ab.id, studentId: inactiveHist.id },
        ],
      },
      {
        roundNumber: 2,
        plan: planMeta(102, "archived", "2026-11-02T10:00:00Z"),
        assignments: [{ dutyTypeId: ab.id, studentId: ben.id }],
      },
      {
        roundNumber: 3,
        plan: planMeta(103, "archived", "2026-11-03T10:00:00Z"),
        assignments: [{ dutyTypeId: ab.id, studentId: ben.id }],
      },
      {
        roundNumber: 4,
        plan: planMeta(104, "active", "2026-11-04T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ilayda.id },
          { dutyTypeId: ab.id, studentId: inactiveActive.id },
        ],
      },
    ];

    // Group 10 filter (showInactive: false): shows Ben (3), İlayda (1), and flagged inactive Ece (1).
    // Excluded Cy (0) does NOT pull Group 10's min down to 0 -> min=1 (İlayda -> tier 0), max=3 (Ben -> tier 4)!
    const group10 = buildFairnessTally({
      rounds,
      dutyTypes: [ab],
      students: [ilayda, ben, outside, inactiveHist, inactiveActive],
      filter: { groupId: 10, search: "", unassignedOnly: false, showInactive: false },
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "tr",
    });

    expect(group10.hiddenInactiveCount).toBe(1);
    expect(group10.columns[0]).toMatchObject({ min: 1, max: 3 });
    expect(
      group10.rows.map((r) => [
        r.student.firstName,
        r.isFlaggedInactive,
        r.cells[0].count,
        r.cells[0].heatTier,
      ]),
    ).toEqual([
      ["Ben", false, 3, 4],
      ["Ece", true, 1, "neutral"],
      ["İlayda", false, 1, 0],
    ]);

    // Turkish dotted İ/i search narrows to İlayda alone -> min === max === 1 -> neutral!
    const trSearch = buildFairnessTally({
      rounds,
      dutyTypes: [ab],
      students: [ilayda, ben, outside, inactiveHist, inactiveActive],
      filter: { groupId: null, search: "ilayda", unassignedOnly: false, showInactive: false },
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "tr",
    });
    expect(trSearch.rows.map((r) => [r.student.id, r.cells[0].heatTier])).toEqual([
      [ilayda.id, "neutral"],
    ]);

    // unassignedOnly against active plan excludes İlayda & Ece (assigned on #4), leaving Ben (Group 10).
    const unassignedActive = buildFairnessTally({
      rounds,
      dutyTypes: [ab],
      students: [ilayda, ben, outside, inactiveHist, inactiveActive],
      filter: { groupId: 10, search: "", unassignedOnly: true, showInactive: false },
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "tr",
    });
    expect(unassignedActive.rows.map((r) => r.student.id)).toEqual([ben.id]);

    // When a draft is provided, unassignedOnly evaluates against the draft instead of the active plan.
    const unassignedDraft = buildFairnessTally({
      rounds,
      draft: {
        plan: planMeta(105, "draft", null),
        assignments: [{ dutyTypeId: ab.id, studentId: ben.id }],
      },
      dutyTypes: [ab],
      students: [ilayda, ben, outside, inactiveHist, inactiveActive],
      filter: { groupId: 10, search: "", unassignedOnly: true, showInactive: false },
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "tr",
    });
    // Both İlayda (active, unassigned in draft) and Ece (still flagged from active plan, unassigned in draft) match.
    expect(unassignedDraft.rows.map((r) => r.student.id)).toEqual([inactiveActive.id, ilayda.id]);
  });

  test("computes areaGroups colSpans across active columns and hides area headers when <=1 area is active", () => {
    const kitchen = { areaId: 10, areaName: "Kitchen", areaPosition: 1 };
    const hallway = { areaId: 20, areaName: "Hallway", areaPosition: 2 };
    const retiredOnlyArea = { areaId: 30, areaName: "Winter", areaPosition: 3 };

    const k1 = dutyType(1, "Dishes", "DS", 1, null, kitchen);
    const k2 = dutyType(2, "Tea", "TE", 2, null, kitchen);
    const h1 = dutyType(3, "Stairs", "ST", 1, null, hallway);
    const r1 = dutyType(4, "Snow", "SN", 1, "2026-10-01T00:00:00Z", retiredOnlyArea);
    const ada = student(10, "Ada", "Alpha");

    // Single active area (plus a retired-only area) -> showAreaHeaders is false.
    const singleArea = buildFairnessTally({
      rounds: [],
      dutyTypes: [k1, k2, r1],
      students: [ada],
      filter: { groupId: null, search: "", unassignedOnly: false },
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "en",
    });
    expect(singleArea.showAreaHeaders).toBe(false);
    expect(singleArea.areaGroups).toEqual([
      { areaId: 10, areaName: "Kitchen", startIndex: 0, colSpan: 2 },
    ]);

    // Two active areas (plus retired-only area omitted) -> showAreaHeaders is true with exact colSpans.
    const multiArea = buildFairnessTally({
      rounds: [],
      dutyTypes: [k1, k2, h1, r1],
      students: [ada],
      filter: { groupId: null, search: "", unassignedOnly: false },
      window: "last10",
      sort: null,
      compareNames,
      formatFullName,
      locale: "en",
    });
    expect(multiArea.showAreaHeaders).toBe(true);
    expect(multiArea.areaGroups).toEqual([
      { areaId: 10, areaName: "Kitchen", startIndex: 0, colSpan: 2 },
      { areaId: 20, areaName: "Hallway", startIndex: 2, colSpan: 1 },
    ]);
  });
});

describe("planFairDraftAssignments", () => {
  test("assigns only unassigned active students to active duty types and handles empty cases", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const retired = dutyType(3, "Old", "OL", 2, "2026-10-10T00:00:00Z");

    const ada = student(10, "Ada", "A");
    const ben = student(20, "Ben", "B");
    const inactive = student(30, "Old", "Student", { isActive: false });
    const draftPlan = planMeta(50, "draft", null);

    // Ada is already assigned AB in the draft; Ben is unassigned; inactive must be skipped; retired skipped.
    const planned = planFairDraftAssignments({
      rounds: [],
      draft: { plan: draftPlan, assignments: [{ dutyTypeId: ab.id, studentId: ada.id }] },
      dutyTypes: [ab, lo, retired],
      students: [ada, ben, inactive],
      window: "last10",
    });

    // Only Ben is assigned, and because AB already has 1 student while LO has 0, Ben gets LO.
    expect(planned).toEqual([{ studentId: ben.id, dutyTypeId: lo.id }]);

    // Empty when no active duty types exist
    expect(
      planFairDraftAssignments({
        rounds: [],
        draft: { plan: draftPlan, assignments: [] },
        dutyTypes: [retired],
        students: [ada, ben],
        window: "last10",
      }),
    ).toEqual([]);

    // Empty when every active student is already assigned in the draft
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

  test("optimizes fairness counts globally across unassigned students rather than greedy order", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);

    const ada = student(10, "Ada", "A");
    const ben = student(20, "Ben", "B");
    const draftPlan = planMeta(50, "draft", null);

    // Ada has 0x AB and 0x LO; Ben has 0x AB and 3x LO.
    // A naive greedy loop over sorted IDs gives Ada -> AB and forces Ben -> LO (3x).
    // Global fairness must give Ben -> AB (0x) and Ada -> LO (0x).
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
    // Ada: AB=1, LO=0. Ben: AB=2, LO=1.
    // Option 1: Ada->LO (0), Ben->AB (2) -> skewed max 2
    // Option 2: Ada->AB (1), Ben->LO (1) -> balanced max 1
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

    // Both Ada and Ben have 1x AB and 1x LO in last10,
    // with the most recent round (#2) having Ada -> AB and Ben -> LO.
    // Avoiding immediate repeats must swap them: Ada -> LO, Ben -> AB.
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

    // Window sensitivity: 12 rounds total.
    // - Rounds #1..#2 (outside last10): Ada had AB (2x), Ben had LO (2x).
    // - Rounds #3..#11: empty.
    // - Round #12 (most recent, inside last10): Ada had LO (1x), Ben had AB (1x).
    // Under "last10": Ada has AB=0, LO=1 -> Ada gets AB, Ben gets LO.
    // Under "all": Ada has AB=2, LO=1 and Ben has AB=1, LO=2 -> Ada gets LO, Ben gets AB!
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

  test("fills 0-count duties first, ignores inactive draft holders in coverage, and keeps headcounts balanced within ±1", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const yk = dutyType(3, "Yemek", "YK", 2);

    const s1 = student(1, "S1", "A");
    const s2 = student(2, "S2", "B");
    const s3 = student(3, "S3", "C");
    const s4 = student(4, "S4", "D");
    const s5 = student(5, "S5", "E");
    const inactiveHolder = student(6, "Old", "Holder", { isActive: false });
    const draftPlan = planMeta(50, "draft", null);

    // s1 is manually assigned to AB (coverage AB=1); inactiveHolder sits on YK (must NOT count -> YK=0).
    // 4 unassigned active students (s2..s5) must bring coverage across AB/LO/YK to {2, 2, 1} (never 3 on AB!).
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

    // Final active coverage: AB started at 1, LO at 0, YK at 0 -> +4 slots => AB=2, LO=2, YK=1 (or AB=1, LO=2, YK=2).
    const counts = new Map<number, number>([
      [ab.id, 1],
      [lo.id, 0],
      [yk.id, 0],
    ]);
    for (const a of planned) {
      counts.set(a.dutyTypeId, (counts.get(a.dutyTypeId) ?? 0) + 1);
    }
    expect([...counts.values()].sort((a, b) => a - b)).toEqual([1, 2, 2]);
    // Both 0-count duties (LO and YK) got at least 1 active student.
    expect(counts.get(lo.id)).toBeGreaterThanOrEqual(1);
    expect(counts.get(yk.id)).toBeGreaterThanOrEqual(1);
  });
});
