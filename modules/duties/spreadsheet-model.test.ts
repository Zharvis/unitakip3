import { describe, expect, test } from "vitest";
import type { DutyType } from "./duty-types-validation";
import type { DutyAssignment, DutyPlanMeta, DutyPlanStudent } from "./plans-model";
import {
  DEFAULT_RECENT_ROUNDS,
  buildCoverage,
  buildRoundMatrix,
  cellMatchesHighlight,
  formatRoundTitle,
  formatShortRoundDate,
  matchesDutiesFilter,
  toggleHighlightedDutyType,
  type PublishedRound,
} from "./spreadsheet-model";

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
const formatDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
};

describe("formatShortRoundDate and formatRoundTitle", () => {
  test("formats short publish dates in facility time (Europe/Berlin) and respects dateFormat order", () => {
    // 2026-11-17T23:30:00Z is 2026-11-18T00:30 in Europe/Berlin (CET = UTC+1).
    expect(formatShortRoundDate("2026-11-17T23:30:00Z", "DD.MM.YYYY")).toBe("18.11");
    expect(formatShortRoundDate("2026-03-05T10:00:00Z", "DD.MM.YYYY")).toBe("05.03");
    expect(formatShortRoundDate("2026-03-05T10:00:00Z", "MM/DD/YYYY")).toBe("03/05");
  });

  test("formats titled rounds as '<title> (#N)' and untitled rounds as '#N · <date>'", () => {
    const fixedDate = () => "17.11.2026";
    expect(
      formatRoundTitle({ title: "November 2026", publishedAt: "2026-11-17T10:00:00Z" }, 4, fixedDate),
    ).toBe("November 2026 (#4)");
    expect(formatRoundTitle({ title: null, publishedAt: "2026-11-17T10:00:00Z" }, 4, fixedDate)).toBe(
      "#4 · 17.11.2026",
    );
    expect(formatRoundTitle({ title: "   ", publishedAt: "2026-11-17T10:00:00Z" }, 2, fixedDate)).toBe(
      "#2 · 17.11.2026",
    );
    expect(formatRoundTitle({ title: null, publishedAt: null }, 1, fixedDate)).toBe("#1");

    const groupedNumber = (n: number) => new Intl.NumberFormat("de-DE").format(n);
    expect(
      formatRoundTitle(
        { title: "Winter", publishedAt: "2026-11-17T10:00:00Z" },
        1200,
        fixedDate,
        groupedNumber,
      ),
    ).toBe("Winter (#1.200)");
    expect(
      formatRoundTitle({ title: null, publishedAt: "2026-11-17T10:00:00Z" }, 1200, fixedDate, groupedNumber),
    ).toBe("#1.200 · 17.11.2026");
  });
});

describe("buildRoundMatrix", () => {
  test("slices recent 10 rounds by default, expands to all, appends optional draft, and formats single/multi/empty/retired cells", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const old = dutyType(3, "Old Stove", "OS", 2, "2026-11-01T10:00:00Z");

    const ada = student(10, "Ada", "A");
    const ben = student(20, "Ben", "B");

    // 12 published rounds: #1..#11 archived, #12 active.
    const rounds: PublishedRound[] = Array.from({ length: 12 }, (_, idx) => {
      const roundNumber = idx + 1;
      const day = String(roundNumber).padStart(2, "0");
      const status = roundNumber === 12 ? "active" : "archived";
      const title = roundNumber === 12 ? "December Rota" : null;
      const assignments: DutyAssignment[] =
        roundNumber === 11
          ? [
              { dutyTypeId: old.id, studentId: ada.id },
              { dutyTypeId: ab.id, studentId: ben.id },
            ]
          : roundNumber === 12
            ? [
                // Out of canonical order on purpose to verify canonical sorting -> "AB, LO".
                { dutyTypeId: lo.id, studentId: ada.id },
                { dutyTypeId: ab.id, studentId: ada.id },
              ]
            : [];
      return {
        roundNumber,
        plan: planMeta(100 + roundNumber, status, `2026-11-${day}T10:00:00Z`, title),
        assignments,
      };
    });

    const recent = buildRoundMatrix({
      rounds,
      dutyTypes: [ab, lo, old],
      students: [ben, ada], // Unsorted input -> should sort alphabetically.
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      window: "recent",
      compareNames,
      formatFullName,
      formatDate,
      locale: "en",
    });

    expect(DEFAULT_RECENT_ROUNDS).toBe(10);
    expect(recent.totalPublishedRounds).toBe(12);
    expect(recent.visiblePublishedRounds).toBe(10);
    expect(recent.hiddenRoundCount).toBe(2);
    expect(recent.columns.map((c) => c.roundNumber)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(recent.columns[9]).toMatchObject({
      kind: "active",
      roundNumber: 12,
      roundLabel: "#12",
      shortDate: "12.11",
      fullTitle: "December Rota (#12)",
      customTitle: "December Rota",
    });
    expect(recent.columns[8]).toMatchObject({
      kind: "archived",
      roundNumber: 11,
      roundLabel: "#11",
      shortDate: "11.11",
      fullTitle: "#11 · 11.11.2026",
      customTitle: null,
    });

    // Alphabetical rows with 1-based Nr. numbering.
    expect(recent.rows.map((r) => [r.rowNumber, r.student.firstName])).toEqual([
      [1, "Ada"],
      [2, "Ben"],
    ]);

    // Ada in #11 has retired OS; in #12 has multi-duty "AB, LO".
    const adaCells = recent.rows[0].cells;
    expect(adaCells[8]).toMatchObject({
      displayText: "OS",
      isEmpty: false,
      hasRetired: true,
      duties: [{ dutyTypeId: old.id, code: "OS", name: "Old Stove", isRetired: true }],
    });
    expect(adaCells[9]).toMatchObject({
      displayText: "AB, LO",
      isEmpty: false,
      hasRetired: false,
      duties: [
        { dutyTypeId: ab.id, code: "AB", name: "Abwasch", isRetired: false },
        { dutyTypeId: lo.id, code: "LO", name: "Lounge", isRetired: false },
      ],
    });

    // Ben in #11 has single duty "AB"; in #12 is unassigned "-".
    const benCells = recent.rows[1].cells;
    expect(benCells[8]).toMatchObject({ displayText: "AB", isEmpty: false, hasRetired: false });
    expect(benCells[9]).toMatchObject({ displayText: "-", isEmpty: true, hasRetired: false, duties: [] });

    // Expanding to "all" includes all 12 rounds + optional rightmost draft column.
    const draft = {
      plan: planMeta(999, "draft", null, "Next"),
      assignments: [{ dutyTypeId: lo.id, studentId: ben.id }],
    };
    const expanded = buildRoundMatrix({
      rounds,
      draft,
      dutyTypes: [ab, lo, old],
      students: [ada, ben],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      window: "all",
      compareNames,
      formatFullName,
      formatDate,
      locale: "en",
    });
    expect(expanded.hiddenRoundCount).toBe(0);
    expect(expanded.columns).toHaveLength(13);
    expect(expanded.columns[0].roundNumber).toBe(1);
    expect(expanded.columns[12]).toMatchObject({
      kind: "draft",
      planId: 999,
      roundNumber: null,
      customTitle: "Next",
    });
    expect(expanded.rows[1].cells[12].displayText).toBe("LO");
  });

  test("hides historical inactive students by default, toggles them with showInactive, and always shows & flags inactive students on active or draft plans", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const activeStudent = student(1, "Ada", "Active", { isActive: true });
    const historicalInactive = student(2, "Ben", "Former", { isActive: false });
    const activePlanInactive = student(3, "Cy", "StuckActive", { isActive: false });
    const draftPlanInactive = student(4, "Dana", "StuckDraft", { isActive: false });

    const rounds: PublishedRound[] = [
      {
        roundNumber: 1,
        plan: planMeta(101, "archived", "2026-10-01T10:00:00Z"),
        assignments: [{ dutyTypeId: ab.id, studentId: historicalInactive.id }],
      },
      {
        roundNumber: 2,
        plan: planMeta(102, "active", "2026-11-01T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: activeStudent.id },
          { dutyTypeId: ab.id, studentId: activePlanInactive.id },
        ],
      },
    ];

    const defaultMatrix = buildRoundMatrix({
      rounds,
      dutyTypes: [ab],
      students: [activeStudent, historicalInactive, activePlanInactive],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      window: "recent",
      compareNames,
      formatFullName,
      formatDate,
      locale: "en",
    });

    // Historical inactive Ben is hidden; Cy (on active plan) is forced visible and flagged!
    expect(defaultMatrix.activeStudentCount).toBe(1);
    expect(defaultMatrix.hiddenInactiveCount).toBe(1);
    expect(defaultMatrix.rows.map((r) => [r.student.firstName, r.isFlaggedInactive])).toEqual([
      ["Ada", false],
      ["Cy", true],
    ]);

    // Turning on showInactive reveals Ben (unflagged, because not on active/draft) alongside Cy (flagged).
    const withInactive = buildRoundMatrix({
      rounds,
      dutyTypes: [ab],
      students: [activeStudent, historicalInactive, activePlanInactive],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: true },
      window: "recent",
      compareNames,
      formatFullName,
      formatDate,
      locale: "en",
    });
    expect(withInactive.rows.map((r) => [r.student.firstName, r.isFlaggedInactive])).toEqual([
      ["Ada", false],
      ["Ben", false],
      ["Cy", true],
    ]);

    // With a draft containing inactive Dana, Dana is also forced visible and flagged red.
    const withDraft = buildRoundMatrix({
      rounds,
      draft: {
        plan: planMeta(103, "draft", null),
        assignments: [{ dutyTypeId: ab.id, studentId: draftPlanInactive.id }],
      },
      dutyTypes: [ab],
      students: [activeStudent, historicalInactive, activePlanInactive, draftPlanInactive],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      window: "recent",
      compareNames,
      formatFullName,
      formatDate,
      locale: "en",
    });
    expect(withDraft.rows.map((r) => [r.student.firstName, r.isFlaggedInactive])).toEqual([
      ["Ada", false],
      ["Cy", true],
      ["Dana", true],
    ]);
  });

  test("filters consistently by Group/Club, Turkish locale-aware name search, and unassigned-only against target round", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const ilayda = student(1, "İlayda", "Şahin", { groupIds: [10, 99] });
    const ben = student(2, "Ben", "Club", { groupIds: [99] });
    const cy = student(3, "Cy", "Other", { groupIds: [20] });

    const rounds: PublishedRound[] = [
      {
        roundNumber: 1,
        plan: planMeta(101, "active", "2026-11-01T10:00:00Z"),
        assignments: [{ dutyTypeId: ab.id, studentId: ilayda.id }],
      },
    ];

    // Standalone predicate checks Turkish dotted İ/i case folding.
    expect(
      matchesDutiesFilter(
        ilayda,
        { groupId: 10, search: "ilayda", unassignedOnly: false },
        false,
        formatFullName,
        "tr",
      ),
    ).toBe(true);
    expect(
      matchesDutiesFilter(
        ilayda,
        { groupId: 10, search: "ilayda", unassignedOnly: true },
        false,
        formatFullName,
        "tr",
      ),
    ).toBe(false);

    // Group/Club filter (99 = Club) + unassignedOnly narrows to Ben (İlayda is assigned on active plan).
    const filtered = buildRoundMatrix({
      rounds,
      dutyTypes: [ab],
      students: [ilayda, ben, cy],
      filter: { groupId: 99, search: "", unassignedOnly: true, showInactive: false },
      window: "recent",
      compareNames,
      formatFullName,
      formatDate,
      locale: "tr",
    });
    expect(filtered.rows.map((r) => [r.rowNumber, r.student.id])).toEqual([[1, ben.id]]);

    // When a draft is provided, unassignedOnly evaluates against the draft rather than the active plan.
    const draftFiltered = buildRoundMatrix({
      rounds,
      draft: {
        plan: planMeta(102, "draft", null),
        assignments: [{ dutyTypeId: ab.id, studentId: ben.id }],
      },
      dutyTypes: [ab],
      students: [ilayda, ben, cy],
      filter: { groupId: 99, search: "", unassignedOnly: true, showInactive: false },
      window: "recent",
      compareNames,
      formatFullName,
      formatDate,
      locale: "tr",
    });
    expect(draftFiltered.rows.map((r) => r.student.id)).toEqual([ilayda.id]);
  });
});

describe("buildCoverage and cross-highlight helpers", () => {
  test("lists active Duty types in canonical order with live active-student counts, omits retired types, and flags 0 active assignees as unassigned", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const yk = dutyType(3, "Yemekhane", "YK", 2);
    const retired = dutyType(4, "Retired Chore", "RC", 3, "2026-10-01T10:00:00Z");

    const ada = student(10, "Ada", "A", { isActive: true });
    const ben = student(20, "Ben", "B", { isActive: true });
    const former = student(30, "Cy", "Inactive", { isActive: false });
    const studentsById = new Map([ada, ben, former].map((s) => [s.id, s]));

    const assignments: DutyAssignment[] = [
      { dutyTypeId: ab.id, studentId: ada.id },
      { dutyTypeId: ab.id, studentId: ben.id },
      // Only an inactive student is on LO -> activeCount is 0, isUnassigned is true!
      { dutyTypeId: lo.id, studentId: former.id },
      // Retired duty type should be omitted completely.
      { dutyTypeId: retired.id, studentId: ada.id },
    ];

    const summary = buildCoverage([ab, lo, yk, retired], assignments, studentsById);
    expect(summary.totalDutyTypes).toBe(3);
    expect(summary.coveredCount).toBe(1);
    expect(summary.unassignedCount).toBe(2);
    expect(summary.rows).toEqual([
      { dutyType: ab, activeCount: 2, inactiveCount: 0, isUnassigned: false },
      { dutyType: lo, activeCount: 0, inactiveCount: 1, isUnassigned: true },
      { dutyType: yk, activeCount: 0, inactiveCount: 0, isUnassigned: true },
    ]);
  });

  test("toggles highlighted Duty type id and matches single or multi-duty cells", () => {
    expect(toggleHighlightedDutyType(null, 5)).toBe(5);
    expect(toggleHighlightedDutyType(5, 5)).toBeNull();
    expect(toggleHighlightedDutyType(5, 7)).toBe(7);

    const cell = {
      duties: [
        { dutyTypeId: 1, code: "AB", name: "Abwasch", isRetired: false },
        { dutyTypeId: 2, code: "LO", name: "Lounge", isRetired: false },
      ],
    };
    expect(cellMatchesHighlight(cell, null)).toBe(false);
    expect(cellMatchesHighlight(cell, 2)).toBe(true);
    expect(cellMatchesHighlight(cell, 9)).toBe(false);
  });
});

describe("buildRoundMatrix grouped by Group", () => {
  test("sections rows by Group A–Z then no Group, Students A–Z within each, ignoring Clubs", () => {
    const groups = [
      { id: 1, name: "Study hall B", kind: "group" as const },
      { id: 2, name: "Study hall A", kind: "group" as const },
      { id: 3, name: "Chess", kind: "club" as const },
      { id: 4, name: "Empty hall", kind: "group" as const },
    ];
    const zoe = student(1, "Zoe", "Z", { groupIds: [1] });
    const ada = student(2, "Ada", "A", { groupIds: [3, 1] });
    const max = student(3, "Max", "M", { groupIds: [2] });
    const cem = student(4, "Cem", "C", { groupIds: [3] });
    const bob = student(5, "Bob", "B");

    const matrix = buildRoundMatrix({
      rounds: [],
      draft: { plan: planMeta(1, "draft", null), assignments: [] },
      dutyTypes: [],
      students: [zoe, ada, max, cem, bob],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      window: "recent",
      compareNames,
      formatFullName,
      formatDate,
      locale: "en",
      groupBy: { groups, compare: (a, b) => a.localeCompare(b, "en") },
    });

    expect(
      matrix.sections.map((s) => [s.group?.name ?? null, s.rows.map((r) => r.student.firstName)]),
    ).toEqual([
      ["Study hall A", ["Max"]],
      ["Study hall B", ["Ada", "Zoe"]],
      [null, ["Bob", "Cem"]],
    ]);
    // The flat rows follow the sections, numbered straight through, for keyboard navigation.
    expect(matrix.rows.map((r) => [r.rowNumber, r.student.firstName])).toEqual([
      [1, "Max"],
      [2, "Ada"],
      [3, "Zoe"],
      [4, "Bob"],
      [5, "Cem"],
    ]);
  });
});
