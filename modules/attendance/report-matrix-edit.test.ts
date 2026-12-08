import { describe, expect, it, test } from "vitest";
import type { WeightedMark } from "./lists";
import type { ReportSection } from "./report";
import { buildReportMatrix, EMPTY_MATRIX } from "./report-matrix";
import {
  activeMatrixMarks,
  applyCellMark,
  buildBatchEditsPayload,
  buildEditDiff,
  createEditSession,
  discardEditSession,
  effectiveCellMark,
  initialSelectedCell,
  isCellDirty,
  isCellEditable,
  pendingEditCount,
  resolveDiscardAction,
  shortcutKeyForMark,
  shouldGuardEditLeave,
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
  it("filters active marks and resolves first-character shortcuts", () => {
    expect(activeMatrixMarks(allMarks).map((m) => m.id)).toEqual([present.id, absent.id, excused.id, late.id]);
    expect(allMarks.map(shortcutKeyForMark)).toEqual(["p", "a", "e", "l", "t"]);
  });

  it("selects the top student in the rightmost Roll call column when entering edit mode", () => {
    expect(initialSelectedCell(EMPTY_MATRIX, sections)).toBeNull();
    expect(initialSelectedCell(matrix, [])).toBeNull();
    expect(initialSelectedCell(matrix, sections)).toEqual({ studentId: 1, rollCallId: 102 });

    expect(createEditSession(matrix, sections, false)).toEqual({
      isEditing: false,
      selectedCell: null,
      overrides: {},
    });
    expect(createEditSession(matrix, sections, true)).toEqual({
      isEditing: true,
      selectedCell: { studentId: 1, rollCallId: 102 },
      overrides: {},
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
});
