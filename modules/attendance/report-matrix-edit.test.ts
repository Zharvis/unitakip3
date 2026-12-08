import { describe, expect, it, test } from "vitest";
import type { WeightedMark } from "./lists";
import type { ReportSection } from "./report";
import { buildReportMatrix, EMPTY_MATRIX } from "./report-matrix";
import {
  activeMatrixMarks,
  applyCellMark,
  applyMatrixKeyIntent,
  buildBatchEditsPayload,
  buildEditDiff,
  canRedo,
  canUndo,
  cellCoordKey,
  computeLivePreview,
  createEditSession,
  cycleMarkByKey,
  cycleMarkBySpace,
  discardEditSession,
  effectiveCellMark,
  initialSelectedCell,
  isCellDirty,
  isCellEditable,
  moveSelectedCell,
  pendingEditCount,
  redoEdit,
  resolveConflictDetails,
  resolveDiscardAction,
  resolveGlobalEditKeyIntent,
  resolveMatrixKeyIntent,
  shortcutKeyForMark,
  shouldGuardEditLeave,
  undoEdit,
  type MatrixKeyEventInput,
} from "./report-matrix-edit";

const present: WeightedMark = {
  id: 1,
  key: "present",
  name: "Present",
  code: "p",
  color: "#2f855a",
  position: 1,
  retiredAt: null,
  weight: 100,
};
const absent: WeightedMark = {
  id: 2,
  key: "absent",
  name: "Absent",
  code: "a",
  color: "#c53030",
  position: 2,
  retiredAt: null,
  weight: 0,
};
const excused: WeightedMark = {
  id: 3,
  key: "excused",
  name: "Excused",
  code: "e",
  color: "#3182ce",
  position: 3,
  retiredAt: null,
  weight: null,
};
const late: WeightedMark = {
  id: 4,
  key: null,
  name: "Late",
  code: "la",
  color: "#d69e2e",
  position: 4,
  retiredAt: null,
  weight: 75,
};
const retiredUsed: WeightedMark = {
  id: 5,
  key: null,
  name: "Trip",
  code: "tr",
  color: "#805ad5",
  position: 5,
  retiredAt: "2026-01-01T00:00:00Z",
  weight: 50,
};

const allMarks = [present, absent, excused, late, retiredUsed];

const sections: ReportSection[] = [
  {
    group: { id: 10, name: "Group A", color: "#112233", kind: "group" },
    average: 100,
    students: [
      {
        studentId: 1,
        firstName: "Ada",
        lastName: "Lovelace",
        name: "Ada Lovelace",
        isActive: true,
        groupId: 10,
        rollCalls: 2,
        unmarked: 0,
        counts: { 1: 2 },
        rate: { percent: 100, counted: 2 },
      },
      {
        studentId: 2,
        firstName: "Ben",
        lastName: "Franklin",
        name: "Ben Franklin",
        isActive: false,
        groupId: 10,
        rollCalls: 1,
        unmarked: 0,
        counts: { 5: 1 },
        rate: { percent: 50, counted: 1 },
      },
    ],
  },
  {
    group: null,
    average: null,
    students: [
      {
        studentId: 3,
        firstName: "Cem",
        lastName: "Kaya",
        name: "Cem Kaya",
        isActive: true,
        groupId: null,
        rollCalls: 2,
        unmarked: 1,
        counts: { 2: 1 },
        rate: { percent: 0, counted: 1 },
      },
    ],
  },
];

const matrix = buildReportMatrix(
  [
    { id: 101, startedAt: "2026-12-01T08:00:00Z", title: "Morning" },
    { id: 102, startedAt: "2026-12-02T20:00:00Z", title: "Evening" },
  ],
  [
    { rollCallId: 101, studentId: 1, markId: present.id },
    { rollCallId: 101, studentId: 2, markId: retiredUsed.id },
    { rollCallId: 101, studentId: 3, markId: null },
    { rollCallId: 102, studentId: 1, markId: present.id },
    // Student 2 is NOT in rollCall 102
    { rollCallId: 102, studentId: 3, markId: absent.id },
  ],
  allMarks,
);

describe("report-matrix-edit", () => {
  it("filters active marks and resolves NFC-normalized first-character shortcuts", () => {
    expect(activeMatrixMarks(allMarks).map((m) => m.id)).toEqual([present.id, absent.id, excused.id, late.id]);
    expect(allMarks.map(shortcutKeyForMark)).toEqual(["p", "a", "e", "l", "t"]);
    expect(shortcutKeyForMark({ code: " E\u0301 " })).toBe("é");
    expect(shortcutKeyForMark({ code: "1" })).toBe("1");
    expect(shortcutKeyForMark({ code: "i" })).toBe("i");
    expect(shortcutKeyForMark({ code: "I" })).toBe("i");
  });

  describe("cycleMarkByKey", () => {
    const customPresent: WeightedMark = { ...present, code: "x" };
    const customAbsent: WeightedMark = { ...absent, code: "2" };
    const sickA: WeightedMark = {
      id: 10,
      key: null,
      name: "Sick A",
      code: "sa",
      color: "#111111",
      position: 5,
      retiredAt: null,
      weight: 50,
    };
    const sickB: WeightedMark = {
      id: 11,
      key: null,
      name: "Sick B",
      code: "sb",
      color: "#222222",
      position: 6,
      retiredAt: null,
      weight: 50,
    };
    const sickShort: WeightedMark = {
      id: 12,
      key: null,
      name: "Sick",
      code: "s",
      color: "#333333",
      position: 4,
      retiredAt: null,
      weight: 50,
    };
    const accented: WeightedMark = {
      id: 13,
      key: null,
      name: "Accented",
      code: "é",
      color: "#444444",
      position: 7,
      retiredAt: null,
      weight: 50,
    };
    const izinli: WeightedMark = {
      id: 15,
      key: null,
      name: "İzinli",
      code: "i",
      color: "#666666",
      position: 9,
      retiredAt: null,
      weight: 100,
    };
    const retiredSameChar: WeightedMark = {
      id: 14,
      key: null,
      name: "Retired S",
      code: "sr",
      color: "#555555",
      position: 8,
      retiredAt: "2026-01-01T00:00:00Z",
      weight: 50,
    };
    const customMarks = [
      customPresent,
      customAbsent,
      excused,
      sickA,
      sickB,
      accented,
      izinli,
      retiredSameChar,
    ];

    test.each([
      {
        label: "single match from unmarked applies customized present code",
        marks: customMarks,
        current: null,
        key: "x",
        expected: customPresent.id,
      },
      {
        label: "single match is case-insensitive and idempotent when already selected",
        marks: customMarks,
        current: excused.id,
        key: "E",
        expected: excused.id,
      },
      {
        label: "digit shortcut applies customized absent code",
        marks: customMarks,
        current: null,
        key: "2",
        expected: customAbsent.id,
      },
      {
        label: "Unicode NFD input matches NFC mark code",
        marks: customMarks,
        current: null,
        key: "e\u0301",
        expected: accented.id,
      },
      {
        label: "ASCII 'I' folds locale-independently to match 'i' mark code (not Turkish dotless 'ı')",
        marks: customMarks,
        current: null,
        key: "I",
        expected: izinli.id,
      },
      {
        label: "Turkish dotless 'ı' does not match 'i' mark code",
        marks: customMarks,
        current: null,
        key: "ı",
        expected: undefined,
      },
      {
        label: "sa/sb sharing 's': unmarked -> sa",
        marks: customMarks,
        current: null,
        key: "s",
        expected: sickA.id,
      },
      {
        label: "sa/sb sharing 's': sa -> sb",
        marks: customMarks,
        current: sickA.id,
        key: "s",
        expected: sickB.id,
      },
      {
        label: "sa/sb sharing 's': sb wraps to sa without unmarked",
        marks: customMarks,
        current: sickB.id,
        key: "s",
        expected: sickA.id,
      },
      {
        label: "s/sa sharing 's': unmarked -> s -> sa -> s",
        marks: [customPresent, sickShort, sickA],
        current: sickShort.id,
        key: "S",
        expected: sickA.id,
      },
      {
        label: "s/sa sharing 's': sa wraps to s",
        marks: [customPresent, sickShort, sickA],
        current: sickA.id,
        key: "s",
        expected: sickShort.id,
      },
      {
        label: "retired mark sharing starting char is never matched",
        marks: [customPresent, retiredSameChar],
        current: null,
        key: "s",
        expected: undefined,
      },
      {
        label: "unmatched key or Space returns undefined",
        marks: customMarks,
        current: null,
        key: " ",
        expected: undefined,
      },
    ])("$label", ({ marks, current, key, expected }) => {
      expect(cycleMarkByKey(marks, current, key)).toBe(expected);
    });
  });

  it("cycles active marks in list order then unmarked then wraps on Space, stepping off retired marks", () => {
    const seen: (number | null)[] = [];
    let current: number | null = null;
    for (let i = 0; i < 6; i += 1) {
      current = cycleMarkBySpace(allMarks, current);
      seen.push(current);
    }
    expect(seen).toEqual([present.id, absent.id, excused.id, late.id, null, present.id]);

    // Stepping off a retired mark positioned mid-list or end-of-list enters the active cycle cleanly.
    const midRetired = [present, absent, retiredUsed, excused];
    expect(cycleMarkBySpace(midRetired, retiredUsed.id)).toBe(excused.id);
    expect(cycleMarkBySpace(allMarks, retiredUsed.id)).toBeNull();
  });

  it("selects the top student in the rightmost Roll call column when entering edit mode", () => {
    expect(initialSelectedCell(EMPTY_MATRIX, sections)).toBeNull();
    expect(initialSelectedCell(matrix, [])).toBeNull();
    expect(initialSelectedCell(matrix, sections)).toEqual({ studentId: 1, rollCallId: 102 });

    expect(createEditSession(matrix, sections, false)).toEqual({
      isEditing: false,
      selectedCell: null,
      overrides: {},
      undoStack: [],
      redoStack: [],
    });
    expect(createEditSession(matrix, sections, true)).toEqual({
      isEditing: true,
      selectedCell: { studentId: 1, rollCallId: 102 },
      overrides: {},
      undoStack: [],
      redoStack: [],
    });
  });

  test.each([
    { label: "marked cell", coord: { studentId: 1, rollCallId: 101 }, editable: true, effective: present.id },
    { label: "unmarked cell", coord: { studentId: 3, rollCallId: 101 }, editable: true, effective: null },
    { label: "retired mark cell", coord: { studentId: 2, rollCallId: 101 }, editable: true, effective: retiredUsed.id },
    { label: "not in Roll call cell", coord: { studentId: 2, rollCallId: 102 }, editable: false, effective: undefined },
  ])("identifies editability and loaded mark for $label", ({ coord, editable, effective }) => {
    expect(isCellEditable(matrix, coord)).toBe(editable);
    expect(effectiveCellMark(matrix, {}, coord)).toBe(effective);
    expect(isCellDirty(matrix, {}, coord)).toBe(false);
  });

  it("applies active marks, allows overwriting retired marks and clearing, and drops dirty state when reverted", () => {
    let session = createEditSession(matrix, sections, true);
    const adaLatest = { studentId: 1, rollCallId: 102 };
    const benRetired = { studentId: 2, rollCallId: 101 };
    const cemUnmarked = { studentId: 3, rollCallId: 101 };

    session = applyCellMark(matrix, session, adaLatest, absent.id);
    session = applyCellMark(matrix, session, benRetired, null);
    session = applyCellMark(matrix, session, cemUnmarked, excused.id);

    expect(session.selectedCell).toEqual(adaLatest);
    expect(effectiveCellMark(matrix, session.overrides, adaLatest)).toBe(absent.id);
    expect(effectiveCellMark(matrix, session.overrides, benRetired)).toBeNull();
    expect(effectiveCellMark(matrix, session.overrides, cemUnmarked)).toBe(excused.id);
    expect(isCellDirty(matrix, session.overrides, adaLatest)).toBe(true);
    expect(pendingEditCount(matrix, session.overrides)).toBe(3);

    // Reverting Ada's cell back to its original mark clears dirty state and drops count.
    session = applyCellMark(matrix, session, adaLatest, present.id);
    expect(isCellDirty(matrix, session.overrides, adaLatest)).toBe(false);
    expect(session.overrides[1]).toBeUndefined();
    expect(pendingEditCount(matrix, session.overrides)).toBe(2);
  });

  test.each([
    { label: "session not editing", editing: false, coord: { studentId: 1, rollCallId: 101 }, markId: absent.id },
    { label: "not-in-Roll-call cell", editing: true, coord: { studentId: 2, rollCallId: 102 }, markId: present.id },
    { label: "retired mark", editing: true, coord: { studentId: 1, rollCallId: 101 }, markId: retiredUsed.id },
    { label: "unknown mark", editing: true, coord: { studentId: 1, rollCallId: 101 }, markId: 999 },
  ])("ignores invalid edit when $label", ({ editing, coord, markId }) => {
    const initial = createEditSession(matrix, sections, editing);
    const next = applyCellMark(matrix, initial, coord, markId);
    expect(next).toBe(initial);
    expect(pendingEditCount(matrix, next.overrides)).toBe(0);
  });

  it("builds chronological diff grouped by Roll call and deterministic batch payload", () => {
    let session = createEditSession(matrix, sections, true);
    session = applyCellMark(matrix, session, { studentId: 3, rollCallId: 102 }, present.id);
    session = applyCellMark(matrix, session, { studentId: 2, rollCallId: 101 }, late.id);
    session = applyCellMark(matrix, session, { studentId: 1, rollCallId: 101 }, null);

    expect(buildEditDiff(matrix, sections, session.overrides)).toEqual({
      totalChanges: 3,
      rollCalls: [
        {
          rollCallId: 101,
          day: "2026-12-01",
          startedAt: "2026-12-01T08:00:00Z",
          title: "Morning",
          changes: [
            { studentId: 1, studentName: "Ada Lovelace", isActive: true, oldMarkId: present.id, newMarkId: null },
            { studentId: 2, studentName: "Ben Franklin", isActive: false, oldMarkId: retiredUsed.id, newMarkId: late.id },
          ],
        },
        {
          rollCallId: 102,
          day: "2026-12-02",
          startedAt: "2026-12-02T20:00:00Z",
          title: "Evening",
          changes: [
            { studentId: 3, studentName: "Cem Kaya", isActive: true, oldMarkId: absent.id, newMarkId: present.id },
          ],
        },
      ],
    });

    expect(buildBatchEditsPayload(matrix, session.overrides)).toEqual([
      { rollCallId: 101, studentId: 1, expectedMarkId: present.id, markId: null },
      { rollCallId: 101, studentId: 2, expectedMarkId: retiredUsed.id, markId: late.id },
      { rollCallId: 102, studentId: 3, expectedMarkId: absent.id, markId: present.id },
    ]);
  });

  test.each([
    {
      label: "empty conflicts returns empty keys and items",
      conflicts: [] as { rollCallId: number; studentId: number }[],
      expectedKeys: [] as string[],
      expectedItems: [],
    },
    {
      label: "matches conflicting cells across Roll calls in chronological and student order",
      conflicts: [
        { rollCallId: 102, studentId: 3 },
        { rollCallId: 101, studentId: 2 },
      ],
      expectedKeys: ["3:102", "2:101"],
      expectedItems: [
        {
          rollCallId: 101,
          studentId: 2,
          studentName: "Ben Franklin",
          rollCallTitle: "Morning",
          startedAt: "2026-12-01T08:00:00Z",
        },
        {
          rollCallId: 102,
          studentId: 3,
          studentName: "Cem Kaya",
          rollCallTitle: "Evening",
          startedAt: "2026-12-02T20:00:00Z",
        },
      ],
    },
  ])("resolveConflictDetails: $label", ({ conflicts, expectedKeys, expectedItems }) => {
    let session = createEditSession(matrix, sections, true);
    session = applyCellMark(matrix, session, { studentId: 3, rollCallId: 102 }, present.id);
    session = applyCellMark(matrix, session, { studentId: 2, rollCallId: 101 }, late.id);
    session = applyCellMark(matrix, session, { studentId: 1, rollCallId: 101 }, null);
    const diff = buildEditDiff(matrix, sections, session.overrides);

    const details = resolveConflictDetails(diff, conflicts);
    expect(details.conflictKeys).toEqual(new Set(expectedKeys));
    expect(details.items).toEqual(expectedItems);
    for (const c of conflicts) {
      expect(details.conflictKeys.has(cellCoordKey(c))).toBe(true);
    }
  });

  it("computes baseline live preview rates from the matrix including unchanged retired marks", () => {
    const preview = computeLivePreview(matrix, sections, {});

    expect(preview.sections.map((s) => ({
      groupId: s.group?.id ?? null,
      average: s.average,
      students: s.students.map((st) => ({ id: st.studentId, rate: st.rate })),
    }))).toEqual([
      {
        groupId: 10,
        average: 75,
        students: [
          { id: 1, rate: { percent: 100, counted: 2 } },
          { id: 2, rate: { percent: 50, counted: 1 } },
        ],
      },
      {
        groupId: null,
        average: 0,
        students: [
          { id: 3, rate: { percent: 0, counted: 1 } },
        ],
      },
    ]);
    expect(preview.rollCallRates).toEqual({ 101: 75, 102: 50 });
    expect(preview.overallAverage).toBe(50);
  });

  test.each([
    {
      label: "weighted edits across marked and unmarked cells",
      edits: [
        { coord: { studentId: 1, rollCallId: 102 }, markId: late.id },
        { coord: { studentId: 2, rollCallId: 101 }, markId: absent.id },
        { coord: { studentId: 3, rollCallId: 101 }, markId: present.id },
      ],
      expectedRates: {
        1: { percent: 87.5, counted: 2 },
        2: { percent: 0, counted: 1 },
        3: { percent: 50, counted: 2 },
      },
      expectedSectionAverages: [43.75, 50],
      expectedRollCallRates: { 101: 200 / 3, 102: 37.5 },
      expectedOverallAverage: 137.5 / 3,
    },
    {
      label: "not-counted mark excludes student from section, roll call, and overall denominators",
      edits: [{ coord: { studentId: 2, rollCallId: 101 }, markId: excused.id }],
      expectedRates: {
        1: { percent: 100, counted: 2 },
        2: null,
        3: { percent: 0, counted: 1 },
      },
      expectedSectionAverages: [100, 0],
      expectedRollCallRates: { 101: 100, 102: 50 },
      expectedOverallAverage: 50,
    },
    {
      label: "all cells unmarked or not-counted yields null across all rates",
      edits: [
        { coord: { studentId: 1, rollCallId: 101 }, markId: excused.id },
        { coord: { studentId: 1, rollCallId: 102 }, markId: null },
        { coord: { studentId: 2, rollCallId: 101 }, markId: excused.id },
        { coord: { studentId: 3, rollCallId: 102 }, markId: excused.id },
      ],
      expectedRates: {
        1: null,
        2: null,
        3: null,
      },
      expectedSectionAverages: [null, null],
      expectedRollCallRates: { 101: null, 102: null },
      expectedOverallAverage: null,
    },
    {
      label: "reverting an edit restores persisted rates while preserving retired mark weight",
      edits: [
        { coord: { studentId: 1, rollCallId: 102 }, markId: absent.id },
        { coord: { studentId: 1, rollCallId: 102 }, markId: present.id },
      ],
      expectedRates: {
        1: { percent: 100, counted: 2 },
        2: { percent: 50, counted: 1 },
        3: { percent: 0, counted: 1 },
      },
      expectedSectionAverages: [75, 0],
      expectedRollCallRates: { 101: 75, 102: 50 },
      expectedOverallAverage: 50,
    },
  ])(
    "recalculates live rates when $label",
    ({ edits, expectedRates, expectedSectionAverages, expectedRollCallRates, expectedOverallAverage }) => {
      let session = createEditSession(matrix, sections, true);
      for (const edit of edits) {
        session = applyCellMark(matrix, session, edit.coord, edit.markId);
      }

      const preview = computeLivePreview(matrix, sections, session.overrides);

      expect(Object.fromEntries(preview.sections.flatMap((s) => s.students.map((st) => [st.studentId, st.rate])))).toEqual(
        expectedRates,
      );
      expect(preview.sections.map((s) => s.average)).toEqual(expectedSectionAverages);
      expect(preview.rollCallRates).toEqual(expectedRollCallRates);
      expect(preview.overallAverage).toBe(expectedOverallAverage);
    },
  );

  it("keeps student row order frozen to pre-edit sort=rate order even when live rates invert", () => {
    const rateSortedSections: ReportSection[] = [
      {
        ...sections[0],
        students: [sections[0].students[1], sections[0].students[0]], // Ben (50%) before Ada (100%)
      },
      sections[1],
    ];

    let session = createEditSession(matrix, rateSortedSections, true);
    session = applyCellMark(matrix, session, { studentId: 2, rollCallId: 101 }, present.id);
    session = applyCellMark(matrix, session, { studentId: 1, rollCallId: 101 }, absent.id);
    session = applyCellMark(matrix, session, { studentId: 1, rollCallId: 102 }, absent.id);

    const preview = computeLivePreview(matrix, rateSortedSections, session.overrides);

    expect(preview.sections[0].students.map((st) => ({ id: st.studentId, rate: st.rate }))).toEqual([
      { id: 2, rate: { percent: 100, counted: 1 } },
      { id: 1, rate: { percent: 0, counted: 2 } },
    ]);
    expect(preview.sections[0].average).toBe(50);
  });

  test.each([
    {
      label: "read-only session",
      buildSession: () => createEditSession(matrix, sections, false),
      bypassGuard: false,
      intent: { kind: "exit" as const },
      expectedGuard: false,
      expectedDecision: { action: "proceed" as const, nextSession: discardEditSession() },
    },
    {
      label: "editing with zero overrides on exit",
      buildSession: () => createEditSession(matrix, sections, true),
      bypassGuard: false,
      intent: { kind: "exit" as const },
      expectedGuard: false,
      expectedDecision: { action: "proceed" as const, nextSession: discardEditSession() },
    },
    {
      label: "editing after reverting cell back to original on filter navigate",
      buildSession: () => {
        const s = applyCellMark(matrix, createEditSession(matrix, sections, true), { studentId: 1, rollCallId: 102 }, absent.id);
        return applyCellMark(matrix, s, { studentId: 1, rollCallId: 102 }, present.id);
      },
      bypassGuard: false,
      intent: { kind: "navigate" as const, href: "/en/attendance/report?sort=rate" },
      expectedGuard: false,
      expectedDecision: { action: "proceed" as const, nextSession: discardEditSession() },
    },
    {
      label: "editing with pending net edits on exit",
      buildSession: () =>
        applyCellMark(matrix, createEditSession(matrix, sections, true), { studentId: 1, rollCallId: 102 }, absent.id),
      bypassGuard: false,
      intent: { kind: "exit" as const },
      expectedGuard: true,
      expectedDecision: { action: "confirm" as const, intent: { kind: "exit" as const } },
    },
    {
      label: "editing with pending net edits on link navigate",
      buildSession: () =>
        applyCellMark(matrix, createEditSession(matrix, sections, true), { studentId: 3, rollCallId: 101 }, excused.id),
      bypassGuard: false,
      intent: { kind: "navigate" as const, href: "/en/attendance/102" },
      expectedGuard: true,
      expectedDecision: { action: "confirm" as const, intent: { kind: "navigate" as const, href: "/en/attendance/102" } },
    },
    {
      label: "editing with pending net edits while bypassGuard is active",
      buildSession: () =>
        applyCellMark(matrix, createEditSession(matrix, sections, true), { studentId: 1, rollCallId: 102 }, absent.id),
      bypassGuard: true,
      intent: { kind: "navigate" as const, href: "/en/attendance/102" },
      expectedGuard: false,
      expectedDecision: { action: "confirm" as const, intent: { kind: "navigate" as const, href: "/en/attendance/102" } },
    },
  ])("resolves leave guard and discard action when $label", ({ buildSession, bypassGuard, intent, expectedGuard, expectedDecision }) => {
    const session = buildSession();
    expect(shouldGuardEditLeave(matrix, session, bypassGuard)).toBe(expectedGuard);
    expect(resolveDiscardAction(matrix, session, intent)).toEqual(expectedDecision);
  });

  describe("moveSelectedCell", () => {
    test.each([
      {
        label: "down skips Group heading row to next section's first student",
        from: { studentId: 2, rollCallId: 101 },
        dir: "down" as const,
        isRtl: false,
        expected: { studentId: 3, rollCallId: 101 },
      },
      {
        label: "up skips Group heading row and lands on read-only 'not in Roll call' cell without zig-zagging",
        from: { studentId: 3, rollCallId: 102 },
        dir: "up" as const,
        isRtl: false,
        expected: { studentId: 2, rollCallId: 102 },
      },
      {
        label: "up continues straight through read-only cell to row above",
        from: { studentId: 2, rollCallId: 102 },
        dir: "up" as const,
        isRtl: false,
        expected: { studentId: 1, rollCallId: 102 },
      },
      {
        label: "LTR right moves to newer Roll call, landing on read-only cell",
        from: { studentId: 2, rollCallId: 101 },
        dir: "right" as const,
        isRtl: false,
        expected: { studentId: 2, rollCallId: 102 },
      },
      {
        label: "LTR left moves to older Roll call",
        from: { studentId: 1, rollCallId: 102 },
        dir: "left" as const,
        isRtl: false,
        expected: { studentId: 1, rollCallId: 101 },
      },
      {
        label: "RTL left moves visually left toward newer Roll call",
        from: { studentId: 1, rollCallId: 101 },
        dir: "left" as const,
        isRtl: true,
        expected: { studentId: 1, rollCallId: 102 },
      },
      {
        label: "RTL right moves visually right toward older Roll call",
        from: { studentId: 1, rollCallId: 102 },
        dir: "right" as const,
        isRtl: true,
        expected: { studentId: 1, rollCallId: 101 },
      },
      {
        label: "clamps at top boundary",
        from: { studentId: 1, rollCallId: 101 },
        dir: "up" as const,
        isRtl: false,
        expected: { studentId: 1, rollCallId: 101 },
      },
      {
        label: "clamps at bottom boundary",
        from: { studentId: 3, rollCallId: 102 },
        dir: "down" as const,
        isRtl: false,
        expected: { studentId: 3, rollCallId: 102 },
      },
      {
        label: "clamps at LTR right boundary",
        from: { studentId: 1, rollCallId: 102 },
        dir: "right" as const,
        isRtl: false,
        expected: { studentId: 1, rollCallId: 102 },
      },
      {
        label: "clamps at RTL left boundary",
        from: { studentId: 1, rollCallId: 102 },
        dir: "left" as const,
        isRtl: true,
        expected: { studentId: 1, rollCallId: 102 },
      },
    ])("$label", ({ from, dir, isRtl, expected }) => {
      expect(moveSelectedCell(matrix, sections, from, dir, isRtl)).toEqual(expected);
    });
  });

  it("undoes and redoes edits in session, restoring retired marks and clearing dirty state", () => {
    const benRetired = { studentId: 2, rollCallId: 101 };
    const adaLatest = { studentId: 1, rollCallId: 102 };
    let session = createEditSession(matrix, sections, true);
    expect(canUndo(session)).toBe(false);
    expect(canRedo(session)).toBe(false);

    // No-op apply does not push undo history.
    session = applyCellMark(matrix, session, adaLatest, present.id);
    expect(canUndo(session)).toBe(false);

    session = applyCellMark(matrix, session, benRetired, null);
    session = applyCellMark(matrix, session, adaLatest, absent.id);
    expect(canUndo(session)).toBe(true);
    expect(pendingEditCount(matrix, session.overrides)).toBe(2);

    // Undo Ada's edit -> clears dirty state for Ada.
    session = undoEdit(matrix, session);
    expect(session.selectedCell).toEqual(adaLatest);
    expect(effectiveCellMark(matrix, session.overrides, adaLatest)).toBe(present.id);
    expect(isCellDirty(matrix, session.overrides, adaLatest)).toBe(false);
    expect(pendingEditCount(matrix, session.overrides)).toBe(1);
    expect(canRedo(session)).toBe(true);

    // Undo Ben's edit -> restores originally retired mark and drops all dirty state.
    session = undoEdit(matrix, session);
    expect(session.selectedCell).toEqual(benRetired);
    expect(effectiveCellMark(matrix, session.overrides, benRetired)).toBe(retiredUsed.id);
    expect(isCellDirty(matrix, session.overrides, benRetired)).toBe(false);
    expect(pendingEditCount(matrix, session.overrides)).toBe(0);
    expect(session.overrides).toEqual({});
    expect(canUndo(session)).toBe(false);

    // Redo reapplies Ben's edit; new edit clears redo stack.
    session = redoEdit(matrix, session);
    expect(effectiveCellMark(matrix, session.overrides, benRetired)).toBeNull();
    expect(pendingEditCount(matrix, session.overrides)).toBe(1);
    expect(canRedo(session)).toBe(true);

    session = applyCellMark(matrix, session, benRetired, excused.id);
    expect(canRedo(session)).toBe(false);
    expect(redoEdit(matrix, session)).toBe(session);
    expect(undoEdit(matrix, createEditSession(matrix, sections, false)).overrides).toEqual({});
  });

  describe("resolveMatrixKeyIntent & applyMatrixKeyIntent", () => {
    const baseKey: MatrixKeyEventInput = {
      key: "",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isComposing: false,
      isRtl: false,
    };

    test.each([
      {
        label: "ArrowDown moves down one row",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "ArrowDown" },
        expectedIntent: { type: "move", direction: "down" },
        expectedCoord: { studentId: 2, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "Enter moves down one row in same column",
        coord: { studentId: 2, rollCallId: 101 },
        input: { ...baseKey, key: "Enter" },
        expectedIntent: { type: "move", direction: "down" },
        expectedCoord: { studentId: 3, rollCallId: 101 },
        expectedMark: retiredUsed.id, // untouched
      },
      {
        label: "Shift+Enter moves up one row in same column",
        coord: { studentId: 3, rollCallId: 101 },
        input: { ...baseKey, key: "Enter", shiftKey: true },
        expectedIntent: { type: "move", direction: "up" },
        expectedCoord: { studentId: 2, rollCallId: 101 },
        expectedMark: null, // untouched
      },
      {
        label: "RTL ArrowLeft moves toward newer column",
        coord: { studentId: 1, rollCallId: 101 },
        input: { ...baseKey, key: "ArrowLeft", isRtl: true },
        expectedIntent: { type: "move", direction: "left" },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "Tab passes through for standard browser focus",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "Tab" },
        expectedIntent: { type: "passthrough" },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "Shift+Tab passes through",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "Tab", shiftKey: true },
        expectedIntent: { type: "passthrough" },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "Escape resolves to cancel",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "Escape" },
        expectedIntent: { type: "cancel" },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "matching mark shortcut applies mark and keeps selection on same cell",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "A", shiftKey: true },
        expectedIntent: { type: "applyMark", markId: absent.id },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: absent.id,
      },
      {
        label: "single-match shortcut when already active is noop (idempotent)",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "p" },
        expectedIntent: { type: "noop" },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "Space advances to next active mark (or unmarked)",
        coord: { studentId: 3, rollCallId: 101 },
        input: { ...baseKey, key: " " },
        expectedIntent: { type: "applyMark", markId: present.id },
        expectedCoord: { studentId: 3, rollCallId: 101 },
        expectedMark: present.id,
      },
      {
        label: "Backspace clears cell to unmarked",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "Backspace" },
        expectedIntent: { type: "applyMark", markId: null },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: null,
      },
      {
        label: "Delete clears cell to unmarked",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "Delete" },
        expectedIntent: { type: "applyMark", markId: null },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: null,
      },
      {
        label: "Ctrl+mark key is ignored (passthrough)",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "a", ctrlKey: true },
        expectedIntent: { type: "passthrough" },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "Cmd+mark key is ignored (passthrough)",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "a", metaKey: true },
        expectedIntent: { type: "passthrough" },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "Alt+ArrowLeft is ignored (passthrough)",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "ArrowLeft", altKey: true },
        expectedIntent: { type: "passthrough" },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "IME composition event is ignored (passthrough)",
        coord: { studentId: 1, rollCallId: 102 },
        input: { ...baseKey, key: "a", isComposing: true },
        expectedIntent: { type: "passthrough" },
        expectedCoord: { studentId: 1, rollCallId: 102 },
        expectedMark: present.id,
      },
      {
        label: "mark key on 'not in Roll call' cell is noop",
        coord: { studentId: 2, rollCallId: 102 },
        input: { ...baseKey, key: "p" },
        expectedIntent: { type: "noop" },
        expectedCoord: { studentId: 2, rollCallId: 102 },
        expectedMark: undefined,
      },
      {
        label: "Space on 'not in Roll call' cell is noop",
        coord: { studentId: 2, rollCallId: 102 },
        input: { ...baseKey, key: " " },
        expectedIntent: { type: "noop" },
        expectedCoord: { studentId: 2, rollCallId: 102 },
        expectedMark: undefined,
      },
      {
        label: "Delete on 'not in Roll call' cell is noop",
        coord: { studentId: 2, rollCallId: 102 },
        input: { ...baseKey, key: "Delete" },
        expectedIntent: { type: "noop" },
        expectedCoord: { studentId: 2, rollCallId: 102 },
        expectedMark: undefined,
      },
    ])("$label", ({ coord, input, expectedIntent, expectedCoord, expectedMark }) => {
      const session = { ...createEditSession(matrix, sections, true), selectedCell: coord };
      expect(resolveMatrixKeyIntent(matrix, session, input)).toEqual(expectedIntent);
      const outcome = applyMatrixKeyIntent(matrix, sections, session, input);
      expect(outcome.intent).toEqual(expectedIntent);
      expect(outcome.session.selectedCell).toEqual(expectedCoord);
      expect(effectiveCellMark(matrix, outcome.session.overrides, coord)).toBe(expectedMark);
    });

    it("handles Undo (Ctrl+Z / Cmd+Z) and Redo (Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y) intents", () => {
      let session = createEditSession(matrix, sections, true);
      session = applyMatrixKeyIntent(matrix, sections, session, { ...baseKey, key: "a" }).session;
      expect(effectiveCellMark(matrix, session.overrides, { studentId: 1, rollCallId: 102 })).toBe(absent.id);

      // Cmd+Z undoes
      const undoOutcome = applyMatrixKeyIntent(matrix, sections, session, {
        ...baseKey,
        key: "z",
        metaKey: true,
      });
      expect(undoOutcome.intent).toEqual({ type: "undo" });
      expect(effectiveCellMark(matrix, undoOutcome.session.overrides, { studentId: 1, rollCallId: 102 })).toBe(
        present.id,
      );

      // Ctrl+Shift+Z redoes
      const redoShiftZ = applyMatrixKeyIntent(matrix, sections, undoOutcome.session, {
        ...baseKey,
        key: "Z",
        ctrlKey: true,
        shiftKey: true,
      });
      expect(redoShiftZ.intent).toEqual({ type: "redo" });
      expect(effectiveCellMark(matrix, redoShiftZ.session.overrides, { studentId: 1, rollCallId: 102 })).toBe(
        absent.id,
      );

      // Ctrl+Z then Ctrl+Y redoes
      const undoneAgain = applyMatrixKeyIntent(matrix, sections, redoShiftZ.session, {
        ...baseKey,
        key: "z",
        ctrlKey: true,
      }).session;
      const redoCtrlY = applyMatrixKeyIntent(matrix, sections, undoneAgain, {
        ...baseKey,
        key: "y",
        ctrlKey: true,
      });
      expect(redoCtrlY.intent).toEqual({ type: "redo" });
      expect(effectiveCellMark(matrix, redoCtrlY.session.overrides, { studentId: 1, rollCallId: 102 })).toBe(
        absent.id,
      );

      // Read-only session passes through everything
      const readOnly = createEditSession(matrix, sections, false);
      expect(resolveMatrixKeyIntent(matrix, readOnly, { ...baseKey, key: "p" })).toEqual({
        type: "passthrough",
      });

      // Global shortcut helper shared with ReportClient window keydown listener
      expect(resolveGlobalEditKeyIntent({ ...baseKey, key: "Escape" })).toBe("cancel");
      expect(resolveGlobalEditKeyIntent({ ...baseKey, key: "z", metaKey: true })).toBe("undo");
      expect(resolveGlobalEditKeyIntent({ ...baseKey, key: "Z", ctrlKey: true, shiftKey: true })).toBe("redo");
      expect(resolveGlobalEditKeyIntent({ ...baseKey, key: "y", ctrlKey: true })).toBe("redo");
      expect(resolveGlobalEditKeyIntent({ ...baseKey, key: "z", ctrlKey: true, altKey: true })).toBeNull();
      expect(resolveGlobalEditKeyIntent({ ...baseKey, key: "Escape", isComposing: true })).toBeNull();
    });
  });
});
