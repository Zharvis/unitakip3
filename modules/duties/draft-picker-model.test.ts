import { describe, expect, test } from "vitest";
import {
  applyStudentDraftDuties,
  buildDraftPickerOptions,
  groupInactiveDraftAssignments,
  resolvePickerKeyIntent,
  stepCyclicIndex,
  stepRowIndex,
  toggleDraftDutySelection,
} from "./draft-picker-model";
import type { DutyType } from "./duty-types-validation";
import { buildStudentFairnessMap } from "./fairness-model";
import {
  summarizeDraftPublish,
  type DutyAssignment,
  type DutyPlanMeta,
  type DutyPlanStudent,
} from "./plans-model";
import { buildCoverage, type PublishedRound } from "./spreadsheet-model";

const makeDuty = (
  id: number,
  code: string,
  name: string,
  opts: { position?: number; retiredAt?: string | null; areaId?: number; areaName?: string; areaPosition?: number } = {},
): DutyType => ({
  id,
  code,
  name,
  description: null,
  areaId: opts.areaId ?? 1,
  areaName: opts.areaName ?? "General",
  areaPosition: opts.areaPosition ?? 0,
  position: opts.position ?? id,
  retiredAt: opts.retiredAt ?? null,
});

const makeStudent = (id: number, firstName: string, isActive = true): DutyPlanStudent => ({
  id,
  firstName,
  lastName: "Student",
  isActive,
  groupIds: [],
});

const makePlan = (id: number, status: "active" | "archived" | "draft"): DutyPlanMeta => ({
  id,
  status,
  title: null,
  publishedAt: status === "draft" ? null : `2026-11-0${id}T10:00:00.000Z`,
  publishedBy: null,
  publishedByName: null,
  createdAt: `2026-11-0${id}T09:00:00.000Z`,
  updatedAt: `2026-11-0${id}T10:00:00.000Z`,
});

describe("applyStudentDraftDuties", () => {
  test("atomically replaces one student's duties, deduplicates, clears, and preserves other students", () => {
    const initial: DutyAssignment[] = [
      { dutyTypeId: 1, studentId: 10 },
      { dutyTypeId: 2, studentId: 10 },
      { dutyTypeId: 2, studentId: 20 },
    ];

    const replaced = applyStudentDraftDuties(initial, 10, [3]);
    expect(replaced).toEqual([
      { dutyTypeId: 2, studentId: 20 },
      { dutyTypeId: 3, studentId: 10 },
    ]);
    // Input array is never mutated.
    expect(initial).toHaveLength(3);

    const multi = applyStudentDraftDuties(replaced, 10, [1, 3, 1]);
    expect(multi).toEqual([
      { dutyTypeId: 2, studentId: 20 },
      { dutyTypeId: 1, studentId: 10 },
      { dutyTypeId: 3, studentId: 10 },
    ]);

    const cleared = applyStudentDraftDuties(multi, 10, []);
    expect(cleared).toEqual([{ dutyTypeId: 2, studentId: 20 }]);
  });
});

describe("toggleDraftDutySelection", () => {
  test("adds an unselected duty and removes an already-selected duty", () => {
    expect(toggleDraftDutySelection([], 2)).toEqual([2]);
    expect(toggleDraftDutySelection([2], 5)).toEqual([2, 5]);
    expect(toggleDraftDutySelection([2, 5], 2)).toEqual([5]);
    expect(toggleDraftDutySelection([5], 5)).toEqual([]);
  });
});

describe("buildDraftPickerOptions", () => {
  const duties: DutyType[] = [
    makeDuty(1, "AB", "Abwasch"),
    makeDuty(2, "LO", "Lounge"),
    makeDuty(3, "YK", "Yemekhane Kontrol"),
    makeDuty(4, "ÖÜ", "Öğrenci Ütü"),
    makeDuty(5, "OLD", "Retired Chore", { retiredAt: "2026-10-01T00:00:00.000Z" }),
  ];

  const ada = makeStudent(10, "Ada");
  const ben = makeStudent(20, "Ben");
  const studentsById = new Map([
    [ada.id, ada],
    [ben.id, ben],
  ]);

  const rounds: PublishedRound[] = [
    {
      roundNumber: 1,
      plan: makePlan(1, "archived"),
      assignments: [
        { dutyTypeId: 1, studentId: ada.id },
        { dutyTypeId: 2, studentId: ben.id },
      ],
    },
    {
      roundNumber: 2,
      plan: makePlan(2, "active"),
      assignments: [{ dutyTypeId: 1, studentId: ada.id }],
    },
  ];

  const draftAssignments: DutyAssignment[] = [
    { dutyTypeId: 2, studentId: ada.id },
    { dutyTypeId: 2, studentId: ben.id },
  ];

  test("omits retired duties and exposes live draft counts, unassigned flags, selection, and live fairness counts", () => {
    const coverage = buildCoverage(duties, draftAssignments, studentsById);
    const fairnessMap = buildStudentFairnessMap({
      rounds,
      draft: { plan: makePlan(3, "draft"), assignments: draftAssignments },
      dutyTypes: duties,
      window: "last10",
    });

    const options = buildDraftPickerOptions({
      dutyTypes: duties,
      coverage,
      fairnessMap,
      studentId: ada.id,
      currentDutyIds: [2],
      query: "",
      locale: "de",
    });

    expect(options.map((o) => o.dutyType.code)).toEqual(["AB", "LO", "YK", "ÖÜ"]);
    // AB: 0 in draft (unassigned), Ada held it twice in published rounds -> fairness 2
    expect(options[0]).toMatchObject({
      draftCount: 0,
      isUnassigned: true,
      fairnessCount: 2,
      isSelected: false,
    });
    // LO: 2 in draft (Ada + Ben), Ada holds it in live draft -> fairness 1, selected
    expect(options[1]).toMatchObject({
      draftCount: 2,
      isUnassigned: false,
      fairnessCount: 1,
      isSelected: true,
    });
    // YK: 0 in draft, Ada never held it -> fairness 0
    expect(options[2]).toMatchObject({
      draftCount: 0,
      isUnassigned: true,
      fairnessCount: 0,
      isSelected: false,
    });
  });

  test("filters by code or name (locale-aware) and ranks exact/prefix code matches first", () => {
    const coverage = buildCoverage(duties, draftAssignments, studentsById);
    const fairnessMap = buildStudentFairnessMap({
      rounds,
      draft: { plan: makePlan(3, "draft"), assignments: draftAssignments },
      dutyTypes: duties,
      window: "last10",
    });

    // Searching "lo" matches LO (exact code match) and "Kontrol" (name substring) -> LO floats first.
    const byCodeOrName = buildDraftPickerOptions({
      dutyTypes: [
        makeDuty(10, "KL", "Klozet"),
        makeDuty(11, "LO", "Lounge"),
      ],
      coverage: buildCoverage(
        [makeDuty(10, "KL", "Klozet"), makeDuty(11, "LO", "Lounge")],
        [],
        studentsById,
      ),
      fairnessMap,
      studentId: ada.id,
      currentDutyIds: [],
      query: "lo",
      locale: "en",
    });
    expect(byCodeOrName.map((o) => o.dutyType.code)).toEqual(["LO", "KL"]);

    // Turkish/German Unicode search works case-insensitively.
    const unicodeMatch = buildDraftPickerOptions({
      dutyTypes: duties,
      coverage,
      fairnessMap,
      studentId: ada.id,
      currentDutyIds: [],
      query: "öü",
      locale: "tr",
    });
    expect(unicodeMatch.map((o) => o.dutyType.code)).toEqual(["ÖÜ"]);

    // Non-matching query returns empty list.
    const empty = buildDraftPickerOptions({
      dutyTypes: duties,
      coverage,
      fairnessMap,
      studentId: ada.id,
      currentDutyIds: [],
      query: "zzz",
      locale: "en",
    });
    expect(empty).toEqual([]);
  });

  test("matches Area name in search and keeps matched options grouped contiguously by Area", () => {
    const multiAreaDuties: DutyType[] = [
      makeDuty(1, "S1", "Sink", { areaId: 10, areaName: "Kitchen", areaPosition: 1 }),
      makeDuty(2, "K", "Counter", { areaId: 10, areaName: "Kitchen", areaPosition: 1 }),
      makeDuty(3, "KA", "Corridor", { areaId: 20, areaName: "Hallway", areaPosition: 2 }),
      makeDuty(4, "SW", "Sweep", { areaId: 20, areaName: "Hallway", areaPosition: 2 }),
    ];
    const coverage = buildCoverage(multiAreaDuties, [], studentsById);
    const fairnessMap = buildStudentFairnessMap({
      rounds: [],
      dutyTypes: multiAreaDuties,
      window: "last10",
    });

    // Typing an area name surfaces every active duty in that area.
    const byArea = buildDraftPickerOptions({
      dutyTypes: multiAreaDuties,
      coverage,
      fairnessMap,
      studentId: ada.id,
      currentDutyIds: [],
      query: "hall",
      locale: "en",
    });
    expect(byArea.map((o) => o.dutyType.code)).toEqual(["KA", "SW"]);

    // Searching "k": K (exact code in Kitchen), KA (prefix in Hallway), S1 (Kitchen area match).
    // Grouping contiguously by area keeps exact match K first while keeping Kitchen options together
    // so visual group order matches flat keyboard index order.
    const groupedSearch = buildDraftPickerOptions({
      dutyTypes: multiAreaDuties,
      coverage,
      fairnessMap,
      studentId: ada.id,
      currentDutyIds: [],
      query: "k",
      locale: "en",
    });
    expect(groupedSearch.map((o) => o.dutyType.code)).toEqual(["K", "S1", "KA"]);
  });
});

describe("keyboard stepping helpers", () => {
  test("stepCyclicIndex wraps cleanly through options and returns -1 for empty lists", () => {
    expect(stepCyclicIndex(0, 0, 1)).toBe(-1);
    expect(stepCyclicIndex(-1, 3, 1)).toBe(0);
    expect(stepCyclicIndex(-1, 3, -1)).toBe(2);
    expect(stepCyclicIndex(0, 3, 1)).toBe(1);
    expect(stepCyclicIndex(2, 3, 1)).toBe(0);
    expect(stepCyclicIndex(0, 3, -1)).toBe(2);
  });

  test("stepRowIndex advances down/up visible rows and returns null at boundaries", () => {
    expect(stepRowIndex(0, 3, 1)).toBe(1);
    expect(stepRowIndex(2, 3, 1)).toBeNull();
    expect(stepRowIndex(1, 3, -1)).toBe(0);
    expect(stepRowIndex(0, 3, -1)).toBeNull();
    expect(stepRowIndex(0, 0, 1)).toBeNull();
  });

  test("resolvePickerKeyIntent only intercepts Enter on search/option and lets Tab reach internal controls before stepping rows", () => {
    const base = {
      shiftKey: false,
      isComposing: false,
      useSheet: false,
      isStudentActive: true,
      focusRole: "search" as const,
      atFirstControl: false,
      atLastControl: false,
      hasActiveOption: true,
    };

    // Escape always closes.
    expect(resolvePickerKeyIntent({ ...base, key: "Escape", focusRole: "control" })).toBe("close");

    // Enter selects active option ONLY from search or option, never from buttons (Multiple / Clear / Close).
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", focusRole: "search" })).toBe(
      "selectActiveOption",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", focusRole: "option" })).toBe(
      "selectActiveOption",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", focusRole: "control" })).toBe(
      "passthrough",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", focusRole: "container" })).toBe(
      "passthrough",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", isComposing: true })).toBe(
      "passthrough",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", hasActiveOption: false })).toBe(
      "passthrough",
    );

    // Tab passes through while navigating internal controls, stepping rows only at popover boundaries.
    expect(resolvePickerKeyIntent({ ...base, key: "Tab", atLastControl: false })).toBe(
      "passthrough",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Tab", atLastControl: true })).toBe(
      "stepRowNext",
    );
    expect(
      resolvePickerKeyIntent({ ...base, key: "Tab", shiftKey: true, atFirstControl: false }),
    ).toBe("passthrough");
    expect(
      resolvePickerKeyIntent({ ...base, key: "Tab", shiftKey: true, atFirstControl: true }),
    ).toBe("stepRowPrev");
    expect(
      resolvePickerKeyIntent({
        ...base,
        key: "Tab",
        shiftKey: true,
        focusRole: "container",
        atFirstControl: false,
      }),
    ).toBe("stepRowPrev");
    // Mobile sheet never hijacks Tab.
    expect(
      resolvePickerKeyIntent({ ...base, key: "Tab", useSheet: true, atLastControl: true }),
    ).toBe("passthrough");

    // ArrowUp / ArrowDown cycle options only when focused on search/option for an active student.
    expect(resolvePickerKeyIntent({ ...base, key: "ArrowDown", focusRole: "search" })).toBe(
      "optionNext",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "ArrowUp", focusRole: "option" })).toBe(
      "optionPrev",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "ArrowDown", focusRole: "control" })).toBe(
      "passthrough",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "ArrowDown", isStudentActive: false })).toBe(
      "passthrough",
    );
  });
});

describe("groupInactiveDraftAssignments and atomic inactive-student clearing", () => {
  test("groups a multi-duty inactive student into one banner entry in canonical duty order and clears all their duties atomically", () => {
    const ab = makeDuty(1, "AB", "Abwasch", { position: 0 });
    const lo = makeDuty(2, "LO", "Lounge", { position: 1 });
    const yk = makeDuty(3, "YK", "Yemekhane", { position: 2 });

    const activeAda = makeStudent(10, "Ada", true);
    const inactiveBen = makeStudent(20, "Ben", false);
    const inactiveCy = makeStudent(30, "Cy", false);
    const studentsById = new Map([activeAda, inactiveBen, inactiveCy].map((s) => [s.id, s]));
    const compareNames = (a: DutyPlanStudent, b: DutyPlanStudent) =>
      a.firstName.localeCompare(b.firstName, "en");

    // Inactive Ben holds 2 draft duties (out of canonical order); inactive Cy holds 1.
    const draftAssignments: DutyAssignment[] = [
      { dutyTypeId: lo.id, studentId: inactiveBen.id },
      { dutyTypeId: ab.id, studentId: inactiveBen.id },
      { dutyTypeId: yk.id, studentId: inactiveCy.id },
      { dutyTypeId: ab.id, studentId: activeAda.id },
    ];

    const summaryBefore = summarizeDraftPublish({
      dutyTypes: [ab, lo, yk],
      activeAssignments: [],
      draftAssignments,
      studentsById,
    });
    expect(summaryBefore.canPublish).toBe(false);
    expect(summaryBefore.inactiveAssignments).toHaveLength(3);

    const grouped = groupInactiveDraftAssignments(summaryBefore.inactiveAssignments, compareNames);
    expect(grouped.map((g) => [g.student.firstName, g.dutyTypes.map((d) => d.code)])).toEqual([
      ["Ben", ["AB", "LO"]],
      ["Cy", ["YK"]],
    ]);

    // Clearing Ben with [] atomically removes both of Ben's draft duties (never leaving a non-empty set
    // that set_draft_student_duties would reject for an inactive student).
    const afterBenCleared = applyStudentDraftDuties(draftAssignments, inactiveBen.id, []);
    expect(afterBenCleared.filter((a) => a.studentId === inactiveBen.id)).toEqual([]);
    expect(afterBenCleared).toEqual([
      { dutyTypeId: yk.id, studentId: inactiveCy.id },
      { dutyTypeId: ab.id, studentId: activeAda.id },
    ]);

    const afterAllCleared = applyStudentDraftDuties(afterBenCleared, inactiveCy.id, []);
    const summaryAfter = summarizeDraftPublish({
      dutyTypes: [ab, lo, yk],
      activeAssignments: [],
      draftAssignments: afterAllCleared,
      studentsById,
    });
    expect(summaryAfter.canPublish).toBe(true);
    expect(summaryAfter.inactiveAssignments).toEqual([]);
  });

  test("lists an inactive Student's Duty types across Duty areas in canonical order", () => {
    const kitchen = { areaId: 10, areaName: "Kitchen", areaPosition: 1 };
    const hallway = { areaId: 20, areaName: "Hallway", areaPosition: 2 };
    // In-area positions interleave: Hallway's first Duty type sits before Kitchen's second.
    const dishes = makeDuty(1, "DI", "Dishes", { ...kitchen, position: 1 });
    const sweep = makeDuty(2, "SW", "Sweep", { ...hallway, position: 2 });
    const mop = makeDuty(3, "MO", "Mop", { ...kitchen, position: 3 });
    const shoes = makeDuty(4, "SH", "Shoes", { ...hallway, position: 1 });
    const inactiveBen = makeStudent(20, "Ben", false);

    const grouped = groupInactiveDraftAssignments(
      [mop, shoes, sweep, dishes].map((dutyType) => ({ student: inactiveBen, dutyType })),
      (a, b) => a.firstName.localeCompare(b.firstName, "en"),
    );

    expect(grouped.map((g) => g.dutyTypes.map((d) => d.code))).toEqual([["DI", "MO", "SH", "SW"]]);
  });
});
