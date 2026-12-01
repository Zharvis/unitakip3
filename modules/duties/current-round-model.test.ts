import { describe, expect, test } from "vitest";
import type { DutyType } from "./duty-types-validation";
import type { DutyPlanMeta, DutyPlanStudent } from "./plans-model";
import type { PublishedRound } from "./spreadsheet-model";
import {
  buildCurrentRoundByDuty,
  buildCurrentRoundByStudent,
  formatCurrentRoundAsText,
  formatCurrentRoundHeading,
  publishedRoundToSource,
  type CurrentRoundSource,
} from "./current-round-model";

const dutyType = (
  id: number,
  name: string,
  code: string,
  position: number,
  options: { description?: string | null; retiredAt?: string | null; areaId?: number; areaName?: string; areaPosition?: number } = {},
): DutyType => ({
  id,
  name,
  code,
  description: options.description ?? null,
  areaId: options.areaId ?? 1,
  areaName: options.areaName ?? "General",
  areaPosition: options.areaPosition ?? 0,
  position,
  retiredAt: options.retiredAt ?? null,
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

const compareNames = (a: DutyPlanStudent, b: DutyPlanStudent) =>
  `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "en");
const formatFullName = (s: DutyPlanStudent) => `${s.firstName} ${s.lastName}`;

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

const formatDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
};

describe("publishedRoundToSource and formatCurrentRoundHeading", () => {
  test("converts published rounds to CurrentRoundSource and formats titled, untitled, and draft headings", () => {
    const activePublished: PublishedRound = {
      roundNumber: 5,
      plan: planMeta(105, "active", "2026-11-20T10:00:00Z", "November Rota"),
      assignments: [],
    };
    const archivedPublished: PublishedRound = {
      roundNumber: 2,
      plan: planMeta(102, "archived", "2026-10-14T10:00:00Z", null),
      assignments: [],
    };

    const activeSource = publishedRoundToSource(activePublished);
    const archivedSource = publishedRoundToSource(archivedPublished);

    expect(activeSource).toMatchObject({ kind: "active", roundNumber: 5, plan: activePublished.plan });
    expect(archivedSource).toMatchObject({ kind: "archived", roundNumber: 2, plan: archivedPublished.plan });

    expect(formatCurrentRoundHeading(activeSource, formatDate, "Draft preview")).toBe(
      "November Rota (#5)",
    );
    expect(formatCurrentRoundHeading(archivedSource, formatDate, "Draft preview")).toBe(
      "#2 · 14.10.2026",
    );

    const titledDraft = {
      kind: "draft" as const,
      plan: planMeta(200, "draft", null, "  December Draft  "),
      roundNumber: null,
    };
    const untitledDraft = {
      kind: "draft" as const,
      plan: planMeta(201, "draft", null, "   "),
      roundNumber: null,
    };

    expect(formatCurrentRoundHeading(titledDraft, formatDate, "Draft preview")).toBe(
      "December Draft",
    );
    expect(formatCurrentRoundHeading(untitledDraft, formatDate, "Draft preview")).toBe(
      "Draft preview",
    );
  });
});

describe("buildCurrentRoundByStudent", () => {
  test("numbers sorted students 1..N, orders multi-duty assignments canonically, marks unassigned students empty, and preserves retired duties on historical rounds", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const old = dutyType(3, "Old Stove", "OS", 2, { retiredAt: "2026-10-15T10:00:00Z" });

    const ada = student(10, "Ada", "Alpha");
    const ben = student(20, "Ben", "Beta");
    const cy = student(30, "Cy", "Gamma");

    const round: CurrentRoundSource = {
      kind: "archived",
      roundNumber: 3,
      plan: planMeta(103, "archived", "2026-10-10T10:00:00Z"),
      assignments: [
        // Out of canonical order on purpose -> Ada should get [AB, LO].
        { dutyTypeId: lo.id, studentId: ada.id },
        { dutyTypeId: ab.id, studentId: ada.id },
        { dutyTypeId: old.id, studentId: cy.id },
      ],
    };

    const model = buildCurrentRoundByStudent({
      round,
      dutyTypes: [ab, lo, old],
      students: [cy, ben, ada], // unsorted input
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      compareNames,
      formatFullName,
      locale: "en",
    });

    expect(model.totalEligibleCount).toBe(3);
    expect(model.activeStudentCount).toBe(3);
    expect(model.assignedCount).toBe(2);
    expect(model.unassignedCount).toBe(1);
    expect(
      model.rows.map((r) => ({
        rowNumber: r.rowNumber,
        student: r.student.firstName,
        codes: r.duties.map((d) => d.code),
        isEmpty: r.isEmpty,
        isFlaggedInactive: r.isFlaggedInactive,
      })),
    ).toEqual([
      { rowNumber: 1, student: "Ada", codes: ["AB", "LO"], isEmpty: false, isFlaggedInactive: false },
      { rowNumber: 2, student: "Ben", codes: [], isEmpty: true, isFlaggedInactive: false },
      { rowNumber: 3, student: "Cy", codes: ["OS"], isEmpty: false, isFlaggedInactive: false },
    ]);
  });

  test("keeps assigned inactive students visible & flagged, toggles unassigned inactive students with showInactive, and applies Group/Club, Turkish search, and unassigned-only filters", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const ilayda = student(1, "İlayda", "Şahin", { groupIds: [10, 99] });
    const ben = student(2, "Ben", "Club", { groupIds: [99] });
    const assignedInactive = student(3, "Cy", "Stuck", { isActive: false, groupIds: [99] });
    const unassignedInactive = student(4, "Dana", "Former", { isActive: false, groupIds: [99] });

    const round: CurrentRoundSource = {
      kind: "active",
      roundNumber: 4,
      plan: planMeta(104, "active", "2026-11-10T10:00:00Z"),
      assignments: [
        { dutyTypeId: ab.id, studentId: ilayda.id },
        { dutyTypeId: ab.id, studentId: assignedInactive.id },
      ],
    };

    const base = buildCurrentRoundByStudent({
      round,
      dutyTypes: [ab],
      students: [ilayda, ben, assignedInactive, unassignedInactive],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      compareNames,
      formatFullName,
      locale: "tr",
    });

    // Dana (unassigned inactive) is hidden; Cy (assigned inactive) is visible & flagged.
    expect(base.rows.map((r) => [r.student.firstName, r.isFlaggedInactive])).toEqual([
      ["Ben", false],
      ["Cy", true],
      ["İlayda", false],
    ]);

    // Enabling showInactive reveals Dana (not flagged).
    const withInactive = buildCurrentRoundByStudent({
      round,
      dutyTypes: [ab],
      students: [ilayda, ben, assignedInactive, unassignedInactive],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: true },
      compareNames,
      formatFullName,
      locale: "tr",
    });
    expect(withInactive.rows.map((r) => [r.student.firstName, r.isFlaggedInactive])).toEqual([
      ["Ben", false],
      ["Cy", true],
      ["Dana", false],
      ["İlayda", false],
    ]);

    // Turkish locale-aware search ("ilayda" matches "İlayda") + Group filter.
    const searched = buildCurrentRoundByStudent({
      round,
      dutyTypes: [ab],
      students: [ilayda, ben, assignedInactive, unassignedInactive],
      filter: { groupId: 10, search: "ilayda", unassignedOnly: false, showInactive: false },
      compareNames,
      formatFullName,
      locale: "tr",
    });
    expect(searched.rows.map((r) => [r.rowNumber, r.student.id])).toEqual([[1, ilayda.id]]);

    // Club filter (99) + unassignedOnly narrows to Ben (re-numbered starting at 1).
    const unassignedOnly = buildCurrentRoundByStudent({
      round,
      dutyTypes: [ab],
      students: [ilayda, ben, assignedInactive, unassignedInactive],
      filter: { groupId: 99, search: "", unassignedOnly: true, showInactive: false },
      compareNames,
      formatFullName,
      locale: "tr",
    });
    expect(unassignedOnly.rows.map((r) => [r.rowNumber, r.student.id])).toEqual([[1, ben.id]]);
  });

  test("evaluates unassignedOnly against unassignedTargetAssignments when inspecting a historical round", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);

    const ada = student(10, "Ada", "Alpha");
    const ben = student(20, "Ben", "Beta");
    const cy = student(30, "Cy", "Gamma");

    // Historical round #1: Ada has AB, Ben is unassigned, Cy has LO.
    const historicalRound: CurrentRoundSource = {
      kind: "archived",
      roundNumber: 1,
      plan: planMeta(101, "archived", "2026-10-01T10:00:00Z"),
      assignments: [
        { dutyTypeId: ab.id, studentId: ada.id },
        { dutyTypeId: lo.id, studentId: cy.id },
      ],
    };

    // Active round #2: Ben has AB; Ada and Cy are unassigned ("-").
    const activeAssignments = [{ dutyTypeId: ab.id, studentId: ben.id }];

    const byStudent = buildCurrentRoundByStudent({
      round: historicalRound,
      unassignedTargetAssignments: activeAssignments,
      dutyTypes: [ab, lo],
      students: [ada, ben, cy],
      filter: { groupId: null, search: "", unassignedOnly: true, showInactive: false },
      compareNames,
      formatFullName,
      locale: "en",
    });

    // Keeps Ada and Cy (unassigned in active round #2), showing their historical duties from #1.
    expect(
      byStudent.rows.map((r) => [r.rowNumber, r.student.firstName, r.duties.map((d) => d.code)]),
    ).toEqual([
      [1, "Ada", ["AB"]],
      [2, "Cy", ["LO"]],
    ]);
  });
});

describe("buildCurrentRoundByDuty", () => {
  test("includes active duty types plus retired types referenced by the round, omits unused retired types, preserves instructions, and flags unassigned & inactive assignees", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0, { description: "Wash pots after dinner." });
    const lo = dutyType(2, "Lounge", "LO", 1, { description: null });
    const yk = dutyType(3, "Yemekhane", "YK", 2);
    const retiredUsed = dutyType(4, "Old Stove", "OS", 3, {
      description: "Clean burner plates.",
      retiredAt: "2026-10-15T10:00:00Z",
    });
    const retiredUnused = dutyType(5, "Legacy Hall", "LH", 4, {
      retiredAt: "2026-09-01T10:00:00Z",
    });

    const ada = student(10, "Ada", "Alpha", { groupIds: [1] });
    const ben = student(20, "Ben", "Beta", { groupIds: [2] });
    const inactive = student(30, "Cy", "Former", { isActive: false, groupIds: [1] });

    const round: CurrentRoundSource = {
      kind: "archived",
      roundNumber: 2,
      plan: planMeta(102, "archived", "2026-10-10T10:00:00Z"),
      assignments: [
        { dutyTypeId: ab.id, studentId: ben.id },
        { dutyTypeId: ab.id, studentId: ada.id },
        // LO only has an inactive student -> activeAssigneeCount === 0 -> isUnassigned === true!
        { dutyTypeId: lo.id, studentId: inactive.id },
        // YK has zero assignees -> isUnassigned === true.
        // retiredUsed has Ada -> kept and marked isRetired === true.
        { dutyTypeId: retiredUsed.id, studentId: ada.id },
      ],
    };

    const base = buildCurrentRoundByDuty({
      round,
      dutyTypes: [ab, lo, yk, retiredUsed, retiredUnused],
      students: [ada, ben, inactive],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      compareNames,
      formatFullName,
      locale: "en",
    });

    expect(base.totalDutyCount).toBe(4);
    expect(base.coveredCount).toBe(2);
    expect(base.unassignedCount).toBe(2);
    expect(
      base.rows.map((r) => ({
        code: r.dutyType.code,
        description: r.dutyType.description,
        isRetired: r.isRetired,
        assignees: r.assignees.map((s) => s.firstName),
        activeAssigneeCount: r.activeAssigneeCount,
        inactiveAssigneeCount: r.inactiveAssigneeCount,
        isUnassigned: r.isUnassigned,
      })),
    ).toEqual([
      {
        code: "AB",
        description: "Wash pots after dinner.",
        isRetired: false,
        assignees: ["Ada", "Ben"],
        activeAssigneeCount: 2,
        inactiveAssigneeCount: 0,
        isUnassigned: false,
      },
      {
        code: "LO",
        description: null,
        isRetired: false,
        assignees: ["Cy"],
        activeAssigneeCount: 0,
        inactiveAssigneeCount: 1,
        isUnassigned: true,
      },
      {
        code: "YK",
        description: null,
        isRetired: false,
        assignees: [],
        activeAssigneeCount: 0,
        inactiveAssigneeCount: 0,
        isUnassigned: true,
      },
      {
        code: "OS",
        description: "Clean burner plates.",
        isRetired: true,
        assignees: ["Ada"],
        activeAssigneeCount: 1,
        inactiveAssigneeCount: 0,
        isUnassigned: false,
      },
    ]);

    // Shared Group/Club filter narrows assignees & keeps only duties with matching assignees.
    const groupFiltered = buildCurrentRoundByDuty({
      round,
      dutyTypes: [ab, lo, yk, retiredUsed, retiredUnused],
      students: [ada, ben, inactive],
      filter: { groupId: 2, search: "", unassignedOnly: false, showInactive: false },
      compareNames,
      formatFullName,
      locale: "en",
    });
    expect(groupFiltered.rows.map((r) => [r.dutyType.code, r.assignees.map((s) => s.firstName)])).toEqual([
      ["AB", ["Ben"]],
    ]);

    // Shared name search narrows assignees & duties to matching students.
    const searched = buildCurrentRoundByDuty({
      round,
      dutyTypes: [ab, lo, yk, retiredUsed, retiredUnused],
      students: [ada, ben, inactive],
      filter: { groupId: null, search: "ada", unassignedOnly: false, showInactive: false },
      compareNames,
      formatFullName,
      locale: "en",
    });
    expect(searched.rows.map((r) => [r.dutyType.code, r.assignees.map((s) => s.firstName)])).toEqual([
      ["AB", ["Ada"]],
      ["OS", ["Ada"]],
    ]);

    // Unassigned-only shows duties with zero active assignees (LO with only inactive Cy, and empty YK).
    const unassigned = buildCurrentRoundByDuty({
      round,
      dutyTypes: [ab, lo, yk, retiredUsed, retiredUnused],
      students: [ada, ben, inactive],
      filter: { groupId: null, search: "", unassignedOnly: true, showInactive: false },
      compareNames,
      formatFullName,
      locale: "en",
    });
    expect(unassigned.rows.map((r) => r.dutyType.code)).toEqual(["LO", "YK"]);
  });

  test("evaluates unassignedOnly against unassignedTargetAssignments when inspecting a historical round", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const retired = dutyType(3, "Old Stove", "OS", 2, { retiredAt: "2026-10-15T10:00:00Z" });

    const ada = student(10, "Ada", "Alpha");
    const ben = student(20, "Ben", "Beta");

    // Historical round #1: AB has Ada, LO has nobody, retired OS has Ada.
    const historicalRound: CurrentRoundSource = {
      kind: "archived",
      roundNumber: 1,
      plan: planMeta(101, "archived", "2026-10-01T10:00:00Z"),
      assignments: [
        { dutyTypeId: ab.id, studentId: ada.id },
        { dutyTypeId: retired.id, studentId: ada.id },
      ],
    };

    // Active round #2: LO has Ben; AB is unassigned in the active round.
    const activeAssignments = [{ dutyTypeId: lo.id, studentId: ben.id }];

    const byDuty = buildCurrentRoundByDuty({
      round: historicalRound,
      unassignedTargetAssignments: activeAssignments,
      dutyTypes: [ab, lo, retired],
      students: [ada, ben],
      filter: { groupId: null, search: "", unassignedOnly: true, showInactive: false },
      compareNames,
      formatFullName,
      locale: "en",
    });

    // Shows AB (unassigned in active round #2) with its historical assignee Ada, omitting covered LO and retired OS.
    expect(
      byDuty.rows.map((r) => [r.dutyType.code, r.assignees.map((s) => s.firstName)]),
    ).toEqual([["AB", ["Ada"]]]);
  });
});

describe("formatCurrentRoundAsText", () => {
  const labels = {
    unassigned: "Unassigned",
    inactive: "Inactive",
    retired: "Retired",
    empty: "No students match these filters.",
  };

  test("formats By Student readout with numbering, codes + full duty names, '-', and localized inactive/retired tags", () => {
    const ab = dutyType(1, "Abwasch", "AB", 0);
    const lo = dutyType(2, "Lounge", "LO", 1);
    const old = dutyType(3, "Old Stove", "OS", 2, { retiredAt: "2026-10-01T10:00:00Z" });

    const ada = student(10, "Ada", "Alpha");
    const ben = student(20, "Ben", "Beta");
    const cy = student(30, "Cy", "Former", { isActive: false });

    const model = buildCurrentRoundByStudent({
      round: {
        kind: "active",
        roundNumber: 12,
        plan: planMeta(112, "active", "2026-11-17T10:00:00Z", "November 2026"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: lo.id, studentId: ada.id },
          { dutyTypeId: old.id, studentId: cy.id },
        ],
      },
      dutyTypes: [ab, lo, old],
      students: [ada, ben, cy],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      compareNames,
      formatFullName,
      locale: "en",
    });

    const text = formatCurrentRoundAsText({
      view: "byStudent",
      heading: "November 2026 (#12)",
      subtitle: "Published 17.11.2026 11:00 by Staff One",
      rows: model.rows,
      formatFullName,
      labels,
    });

    expect(text).toBe(
      [
        "November 2026 (#12)",
        "Published 17.11.2026 11:00 by Staff One",
        "",
        "1. Ada Alpha — [AB] Abwasch, [LO] Lounge",
        "2. Ben Beta — -",
        "3. Cy Former (Inactive) — [OS] Old Stove (Retired)",
      ].join("\n"),
    );

    const emptyText = formatCurrentRoundAsText({
      view: "byStudent",
      heading: "#12 · 17.11.2026",
      rows: [],
      formatFullName,
      labels,
    });
    expect(emptyText).toBe("#12 · 17.11.2026\n\nNo students match these filters.");
  });

  test("formats By Duty readout with codes, full names, localized unassigned/inactive/retired tags, and empty fallback", () => {
    const ab = dutyType(1, "Mutfak", "MF", 0);
    const lo = dutyType(2, "Salon", "SL", 1);
    const old = dutyType(3, "Eski Ocak", "EO", 2, { retiredAt: "2026-10-01T10:00:00Z" });

    const ada = student(10, "Ada", "Aydın");
    const cy = student(30, "Cem", "Eski", { isActive: false });

    const model = buildCurrentRoundByDuty({
      round: {
        kind: "archived",
        roundNumber: 4,
        plan: planMeta(104, "archived", "2026-10-20T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: cy.id },
          { dutyTypeId: old.id, studentId: ada.id },
        ],
      },
      dutyTypes: [ab, lo, old],
      students: [ada, cy],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      compareNames,
      formatFullName,
      locale: "tr",
    });

    const text = formatCurrentRoundAsText({
      view: "byDuty",
      heading: "#4 · 20.10.2026",
      rows: model.rows,
      formatFullName,
      labels: {
        unassigned: "Atanmamış",
        inactive: "Pasif",
        retired: "Emekli",
        empty: "Eşleşen görev yok.",
      },
    });

    expect(text).toBe(
      [
        "#4 · 20.10.2026",
        "",
        "[MF] Mutfak: Ada Aydın, Cem Eski (Pasif)",
        "[SL] Salon: Atanmamış",
        "[EO] Eski Ocak (Emekli): Ada Aydın",
      ].join("\n"),
    );
  });

  test("groups By Duty plain text under Area headings separated by blank lines when 2+ areas are visible", () => {
    const k1 = dutyType(1, "Dishes", "DS", 1, { areaId: 10, areaName: "Kitchen", areaPosition: 1 });
    const k2 = dutyType(2, "Tea", "TE", 2, { areaId: 10, areaName: "Kitchen", areaPosition: 1 });
    const h1 = dutyType(3, "Stairs", "ST", 1, { areaId: 20, areaName: "Hallway", areaPosition: 2 });
    const ada = student(10, "Ada", "Alpha");
    const ben = student(20, "Ben", "Beta");

    const model = buildCurrentRoundByDuty({
      round: {
        kind: "active",
        roundNumber: 5,
        plan: planMeta(105, "active", "2026-11-20T10:00:00Z"),
        assignments: [
          { dutyTypeId: k1.id, studentId: ada.id },
          { dutyTypeId: h1.id, studentId: ben.id },
        ],
      },
      dutyTypes: [k1, k2, h1],
      students: [ada, ben],
      filter: { groupId: null, search: "", unassignedOnly: false, showInactive: false },
      compareNames,
      formatFullName,
      locale: "en",
    });

    const text = formatCurrentRoundAsText({
      view: "byDuty",
      heading: "#5 · 20.11.2026",
      rows: model.rows,
      formatFullName,
      labels,
    });

    expect(text).toBe(
      [
        "#5 · 20.11.2026",
        "",
        "Kitchen",
        "[DS] Dishes: Ada Alpha",
        "[TE] Tea: Unassigned",
        "",
        "Hallway",
        "[ST] Stairs: Ben Beta",
      ].join("\n"),
    );
  });
});
