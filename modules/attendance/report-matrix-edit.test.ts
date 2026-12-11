import { describe, expect, it, test } from "vitest";
import type { WeightedMark } from "./lists";
import { buildReport, type ReportMatrix, type ReportSection } from "./report-model";
import {
  activeMarks,
  cellKeyIntent,
  cellView,
  conflictDetails,
  diff,
  globalKeyIntent,
  guardsLeave,
  initialSession,
  pendingCount,
  preview,
  reportEditSession,
  shortcutKeyForMark,
  type MatrixCellCoord,
  type MatrixKeyEventInput,
  type MatrixConflictCell,
  type MatrixKeyIntent,
  type ReportEditEvent,
  type ReportEditPhase,
  type ReportEditState,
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
        publicId: "st0001",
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
        publicId: "st0002",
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
        publicId: "st0003",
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

const EMPTY_MATRIX: ReportMatrix = { rollCalls: [], days: [], marks: [], cells: {} };

const { matrix } = buildReport({
  rollCalls: [
    { id: 101, publicId: "rc101a", startedAt: "2026-12-01T08:00:00Z", title: "Morning" },
    { id: 102, publicId: "rc102b", startedAt: "2026-12-02T20:00:00Z", title: "Evening" },
  ],
  cells: [
    { rollCallId: 101, studentId: 1, markId: present.id },
    { rollCallId: 101, studentId: 2, markId: retiredUsed.id },
    { rollCallId: 101, studentId: 3, markId: null },
    { rollCallId: 102, studentId: 1, markId: present.id },
    // Ben is NOT in Roll call 102
    { rollCallId: 102, studentId: 3, markId: absent.id },
  ],
  students: sections.flatMap((s) => s.students),
  memberships: [],
  groups: [],
  marks: allMarks,
  groupFilter: null,
  sort: "name",
  compare: (a, b) => a.localeCompare(b),
});

const FILTER = "2026-12-01:2026-12-31::::name:matrix";

/** Feeds `events` through the edit session, from a fresh session over the shared fixture by default. */
function run(events: readonly ReportEditEvent[], from: ReportEditState = initialSession(matrix, sections, FILTER)) {
  return events.reduce(reportEditSession, from);
}

const ada101 = { studentId: 1, rollCallId: 101 };
const ada102 = { studentId: 1, rollCallId: 102 };
const ben101 = { studentId: 2, rollCallId: 101 };
const ben102 = { studentId: 2, rollCallId: 102 };
const cem101 = { studentId: 3, rollCallId: 101 };
const cem102 = { studentId: 3, rollCallId: 102 };

type Case = { label: string; events: ReportEditEvent[] };

const baseKey: MatrixKeyEventInput = {
  key: "",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  isRtl: false,
};

describe("report edit session", () => {
  describe("cellView", () => {
    test.each<Case & { coord: MatrixCellCoord; expected: ReturnType<typeof cellView> }>([
      {
        label: "marked cell",
        events: [],
        coord: ada101,
        expected: { mark: present, dirty: false, editable: true, selected: false, conflicted: false },
      },
      {
        label: "unmarked cell",
        events: [],
        coord: cem101,
        expected: { mark: null, dirty: false, editable: true, selected: false, conflicted: false },
      },
      {
        label: "retired mark cell",
        events: [],
        coord: ben101,
        expected: { mark: retiredUsed, dirty: false, editable: true, selected: false, conflicted: false },
      },
      {
        label: "not in Roll call cell",
        events: [],
        coord: ben102,
        expected: { mark: undefined, dirty: false, editable: false, selected: false, conflicted: false },
      },
      {
        label: "entering Edit mode selects the top student in the latest Roll call",
        events: [{ type: "enter" }],
        coord: ada102,
        expected: { mark: present, dirty: false, editable: true, selected: true, conflicted: false },
      },
    ])("$label", ({ events, coord, expected }) => {
      expect(cellView(run(events), coord)).toEqual(expected);
    });

    it("selects nothing when entering Edit mode on an empty matrix", () => {
      expect(run([{ type: "enter" }], initialSession(EMPTY_MATRIX, sections, FILTER)).selectedCell).toBeNull();
    });
  });

  it("offers active marks in list order and NFC-normalized first-character shortcuts", () => {
    expect({
      active: activeMarks(matrix.marks).map((m) => m.id),
      shortcuts: [...allMarks, { code: " É " }, { code: "1" }, { code: "I" }].map(shortcutKeyForMark),
    }).toEqual({
      active: [present.id, absent.id, excused.id, late.id],
      shortcuts: ["p", "a", "e", "l", "t", "é", "1", "i"],
    });
  });

  describe("applyMark", () => {
    test.each<Case & { coord: MatrixCellCoord; mark: WeightedMark | null | undefined; pending: number }>([
      {
        label: "overwrites a retired mark with an active one",
        events: [{ type: "selectCell", coord: ben101 }, { type: "applyMark", markId: late.id }],
        coord: ben101,
        mark: late,
        pending: 1,
      },
      {
        label: "clears a cell to unmarked",
        events: [{ type: "applyMark", markId: null }],
        coord: ada102,
        mark: null,
        pending: 1,
      },
      {
        label: "reverting to the loaded mark drops the pending edit",
        events: [
          { type: "applyMark", markId: absent.id },
          { type: "applyMark", markId: present.id },
        ],
        coord: ada102,
        mark: present,
        pending: 0,
      },
      {
        label: "refuses a retired mark",
        events: [{ type: "applyMark", markId: retiredUsed.id }],
        coord: ada102,
        mark: present,
        pending: 0,
      },
      {
        label: "refuses an unknown mark",
        events: [{ type: "applyMark", markId: 999 }],
        coord: ada102,
        mark: present,
        pending: 0,
      },
      {
        label: "refuses a 'not in Roll call' cell",
        events: [{ type: "selectCell", coord: ben102 }, { type: "applyMark", markId: present.id }],
        coord: ben102,
        mark: undefined,
        pending: 0,
      },
    ])("$label", ({ events, coord, mark, pending }) => {
      const state = run([{ type: "enter" }, ...events]);
      expect({ mark: cellView(state, coord).mark, dirty: cellView(state, coord).dirty, pending: pendingCount(state) }).toEqual({
        mark,
        dirty: pending > 0,
        pending,
      });
    });

    it("ignores marks while viewing", () => {
      const state = run([{ type: "selectCell", coord: ada101 }, { type: "applyMark", markId: absent.id }]);
      expect({ selected: cellView(state, ada101).selected, pending: pendingCount(state) }).toEqual({ selected: false, pending: 0 });
    });
  });

  describe("mark keys", () => {
    const mark = (id: number, code: string, extra: Partial<WeightedMark> = {}): WeightedMark => ({
      id,
      key: null,
      name: code,
      code,
      color: "#000000",
      position: id,
      retiredAt: null,
      weight: 50,
      ...extra,
    });
    const x = mark(1, "x");
    const two = mark(2, "2");
    const e = mark(3, "e");
    const sa = mark(10, "sa");
    const sb = mark(11, "sb");
    const s = mark(12, "s");
    const accented = mark(13, "é");
    const i = mark(15, "i");
    const retiredS = mark(14, "sr", { retiredAt: "2026-01-01T00:00:00Z" });
    const custom = [x, two, e, sa, sb, accented, i, retiredS];

    /** One student in one Roll call holding `current`, selected in Edit mode. */
    function oneCell(marks: WeightedMark[], current: number | null) {
      const one: ReportMatrix = {
        rollCalls: [{ id: 1, publicId: "rc001a", day: "2026-12-01", startedAt: "2026-12-01T08:00:00Z", title: null }],
        days: [],
        marks,
        cells: { 1: { 1: current } },
      };
      return run([{ type: "enter" }], initialSession(one, [{ ...sections[0], students: [sections[0].students[0]] }], FILTER));
    }

    test.each([
      { label: "a single match applies that mark", marks: custom, current: null, key: "x", expected: x.id },
      { label: "matching is case-insensitive and idempotent", marks: custom, current: e.id, key: "E", expected: e.id },
      { label: "digit shortcut", marks: custom, current: null, key: "2", expected: two.id },
      { label: "NFD input matches an NFC code", marks: custom, current: null, key: "é", expected: accented.id },
      { label: "ASCII 'I' folds to 'i' locale-independently", marks: custom, current: null, key: "I", expected: i.id },
      { label: "Turkish dotless 'ı' doesn't match 'i'", marks: custom, current: null, key: "ı", expected: null },
      { label: "sa/sb: unmarked -> sa", marks: custom, current: null, key: "s", expected: sa.id },
      { label: "sa/sb: sa -> sb", marks: custom, current: sa.id, key: "s", expected: sb.id },
      { label: "sa/sb: sb wraps to sa without unmarked", marks: custom, current: sb.id, key: "s", expected: sa.id },
      { label: "s/sa: s -> sa", marks: [x, s, sa], current: s.id, key: "S", expected: sa.id },
      { label: "s/sa: sa wraps to s", marks: [x, s, sa], current: sa.id, key: "s", expected: s.id },
      { label: "a retired mark sharing the character never matches", marks: [x, retiredS], current: null, key: "s", expected: null },
      { label: "Space steps to the next active mark", marks: allMarks, current: excused.id, key: " ", expected: late.id },
      { label: "Space steps from the last active mark to unmarked", marks: allMarks, current: late.id, key: " ", expected: null },
      { label: "Space wraps from unmarked to the first mark", marks: allMarks, current: null, key: " ", expected: present.id },
      {
        label: "Space steps off a retired mark mid-list",
        marks: [present, absent, retiredUsed, excused],
        current: retiredUsed.id,
        key: " ",
        expected: excused.id,
      },
      { label: "Backspace clears", marks: allMarks, current: present.id, key: "Backspace", expected: null },
      { label: "Delete clears", marks: allMarks, current: present.id, key: "Delete", expected: null },
    ])("$label", ({ marks, current, key, expected }) => {
      const state = reportEditSession(oneCell(marks, current), { type: "cellKey", input: { ...baseKey, key } });
      expect(cellView(state, { studentId: 1, rollCallId: 1 }).mark?.id ?? null).toBe(expected);
    });
  });

  describe("cell keys", () => {
    test.each<{
      label: string;
      from: MatrixCellCoord;
      input: Partial<MatrixKeyEventInput>;
      intent: MatrixKeyIntent;
      to: MatrixCellCoord;
      mark: WeightedMark | null | undefined;
    }>([
      { label: "ArrowDown skips the Group heading", from: ben101, input: { key: "ArrowDown" }, intent: { type: "move", direction: "down" }, to: cem101, mark: retiredUsed },
      { label: "ArrowUp lands on a 'not in Roll call' cell", from: cem102, input: { key: "ArrowUp" }, intent: { type: "move", direction: "up" }, to: ben102, mark: absent },
      { label: "ArrowUp clamps at the top", from: ada101, input: { key: "ArrowUp" }, intent: { type: "move", direction: "up" }, to: ada101, mark: present },
      { label: "ArrowDown clamps at the bottom", from: cem102, input: { key: "ArrowDown" }, intent: { type: "move", direction: "down" }, to: cem102, mark: absent },
      { label: "LTR ArrowRight moves to the newer Roll call", from: ben101, input: { key: "ArrowRight" }, intent: { type: "move", direction: "right" }, to: ben102, mark: retiredUsed },
      { label: "LTR ArrowLeft moves to the older Roll call", from: ada102, input: { key: "ArrowLeft" }, intent: { type: "move", direction: "left" }, to: ada101, mark: present },
      { label: "LTR ArrowRight clamps", from: ada102, input: { key: "ArrowRight" }, intent: { type: "move", direction: "right" }, to: ada102, mark: present },
      { label: "RTL ArrowLeft moves to the newer Roll call", from: ada101, input: { key: "ArrowLeft", isRtl: true }, intent: { type: "move", direction: "left" }, to: ada102, mark: present },
      { label: "RTL ArrowRight moves to the older Roll call", from: ada102, input: { key: "ArrowRight", isRtl: true }, intent: { type: "move", direction: "right" }, to: ada101, mark: present },
      { label: "RTL ArrowLeft clamps", from: ada102, input: { key: "ArrowLeft", isRtl: true }, intent: { type: "move", direction: "left" }, to: ada102, mark: present },
      { label: "Enter moves down", from: ben101, input: { key: "Enter" }, intent: { type: "move", direction: "down" }, to: cem101, mark: retiredUsed },
      { label: "Shift+Enter moves up", from: cem101, input: { key: "Enter", shiftKey: true }, intent: { type: "move", direction: "up" }, to: ben101, mark: null },
      { label: "Tab passes through", from: ada102, input: { key: "Tab" }, intent: { type: "passthrough" }, to: ada102, mark: present },
      { label: "a shortcut applies its mark and keeps the selection", from: ada102, input: { key: "A", shiftKey: true }, intent: { type: "applyMark", markId: absent.id }, to: ada102, mark: absent },
      { label: "the shortcut of the current mark is a noop", from: ada102, input: { key: "p" }, intent: { type: "noop" }, to: ada102, mark: present },
      { label: "an unmatched key passes through", from: ada102, input: { key: "q" }, intent: { type: "passthrough" }, to: ada102, mark: present },
      { label: "Backspace on an unmarked cell is a noop", from: cem101, input: { key: "Backspace" }, intent: { type: "noop" }, to: cem101, mark: null },
      { label: "Ctrl+mark key passes through", from: ada102, input: { key: "a", ctrlKey: true }, intent: { type: "passthrough" }, to: ada102, mark: present },
      { label: "Alt+Arrow passes through", from: ada102, input: { key: "ArrowLeft", altKey: true }, intent: { type: "passthrough" }, to: ada102, mark: present },
      { label: "IME composition passes through", from: ada102, input: { key: "a", isComposing: true }, intent: { type: "passthrough" }, to: ada102, mark: present },
      { label: "a mark key on 'not in Roll call' is a noop", from: ben102, input: { key: "p" }, intent: { type: "noop" }, to: ben102, mark: undefined },
      { label: "Space on 'not in Roll call' is a noop", from: ben102, input: { key: " " }, intent: { type: "noop" }, to: ben102, mark: undefined },
      { label: "an unmatched key on 'not in Roll call' passes through", from: ben102, input: { key: "q" }, intent: { type: "passthrough" }, to: ben102, mark: undefined },
    ])("$label", ({ from, input, intent, to, mark }) => {
      const before = run([{ type: "enter" }, { type: "selectCell", coord: from }]);
      const key = { ...baseKey, ...input };
      const after = reportEditSession(before, { type: "cellKey", input: key });
      expect({ intent: cellKeyIntent(before, key), to: after.selectedCell, mark: cellView(after, from).mark }).toEqual({ intent, to, mark });
    });

    it("passes every key through while viewing", () => {
      const state = initialSession(matrix, sections, FILTER);
      expect(cellKeyIntent(state, { ...baseKey, key: "p" })).toEqual({ type: "passthrough" });
      expect(reportEditSession(state, { type: "cellKey", input: { ...baseKey, key: "ArrowDown" } })).toBe(state);
    });
  });

  it("resolves global shortcuts", () => {
    expect(
      [
        { key: "Escape" },
        { key: "z", metaKey: true },
        { key: "Z", ctrlKey: true, shiftKey: true },
        { key: "y", ctrlKey: true },
        { key: "z", ctrlKey: true, altKey: true },
        { key: "Escape", isComposing: true },
        { key: "Escape", altKey: true },
        { key: "a", ctrlKey: true },
      ].map((input) => globalKeyIntent({ ...baseKey, ...input })),
    ).toEqual(["cancel", "undo", "redo", "redo", null, null, null, null]);
  });

  describe("undo and redo", () => {
    const edits: ReportEditEvent[] = [
      { type: "enter" },
      { type: "selectCell", coord: ben101 },
      { type: "applyMark", markId: null },
      { type: "selectCell", coord: ada102 },
      { type: "applyMark", markId: present.id }, // no change, no history
      { type: "applyMark", markId: absent.id },
      { type: "selectCell", coord: cem102 },
    ];
    const cellKey = (input: Partial<MatrixKeyEventInput>): ReportEditEvent => ({ type: "cellKey", input: { ...baseKey, ...input } });
    const globalKey = (input: Partial<MatrixKeyEventInput>): ReportEditEvent => ({ type: "globalKey", input: { ...baseKey, ...input } });

    test.each<Case & { selected: MatrixCellCoord; ben: WeightedMark | null; ada: WeightedMark | null }>([
      { label: "nothing undone", events: [], selected: cem102, ben: null, ada: absent },
      { label: "Cmd+Z undoes the latest change and selects its cell", events: [cellKey({ key: "z", metaKey: true })], selected: ada102, ben: null, ada: present },
      {
        label: "undoing twice restores the retired mark",
        events: [cellKey({ key: "z", metaKey: true }), globalKey({ key: "z", ctrlKey: true })],
        selected: ben101,
        ben: retiredUsed,
        ada: present,
      },
      {
        label: "undo past the start is a noop",
        events: [globalKey({ key: "z", ctrlKey: true }), globalKey({ key: "z", ctrlKey: true }), globalKey({ key: "z", ctrlKey: true })],
        selected: ben101,
        ben: retiredUsed,
        ada: present,
      },
      {
        label: "Ctrl+Shift+Z redoes",
        events: [globalKey({ key: "z", ctrlKey: true }), globalKey({ key: "z", ctrlKey: true }), cellKey({ key: "Z", ctrlKey: true, shiftKey: true })],
        selected: ben101,
        ben: null,
        ada: present,
      },
      {
        label: "a new edit clears what Ctrl+Y could redo",
        events: [globalKey({ key: "z", ctrlKey: true }), { type: "applyMark", markId: excused.id }, globalKey({ key: "y", ctrlKey: true })],
        selected: ada102,
        ben: null,
        ada: excused,
      },
    ])("$label", ({ events, selected, ben, ada }) => {
      const state = run([...edits, ...events]);
      expect({ selected: state.selectedCell, ben: cellView(state, ben101).mark, ada: cellView(state, ada102).mark }).toEqual({ selected, ben, ada });
    });
  });

  describe("save cycle", () => {
    const edited: ReportEditEvent[] = [{ type: "enter" }, { type: "applyMark", markId: absent.id }];
    const conflicted: ReportEditEvent[] = [
      ...edited,
      { type: "openConfirm" },
      { type: "save" },
      {
        type: "saveConflicted",
        conflicts: [
          { rollCallId: 102, studentId: 1 },
          { rollCallId: 999, studentId: 9 },
        ],
      },
    ];
    const adaConflict = { rollCallId: 102, studentId: 1, studentName: "Ada Lovelace", rollCallTitle: "Evening", startedAt: "2026-12-02T20:00:00Z" };
    const escape: ReportEditEvent = { type: "cellKey", input: { ...baseKey, key: "Escape" } };
    const linkIntent = { kind: "navigate", href: "/en/attendance/102" } as const;
    const link: ReportEditEvent = { type: "navigate", href: linkIntent.href };

    test.each<Case & { phase: ReportEditPhase; pending: number; saveError?: string; guards: boolean; conflicts?: MatrixConflictCell[] }>([
      { label: "Save needs a pending edit", events: [{ type: "enter" }, { type: "openConfirm" }], phase: { kind: "editing" }, pending: 0, guards: false },
      { label: "Save opens the confirmation", events: [...edited, { type: "openConfirm" }], phase: { kind: "confirming" }, pending: 1, guards: true },
      {
        label: "cell keys are ignored while confirming",
        events: [...edited, { type: "openConfirm" }, { type: "cellKey", input: { ...baseKey, key: "p" } }],
        phase: { kind: "confirming" },
        pending: 1,
        guards: true,
      },
      {
        label: "confirming saves the pending edits",
        events: [...edited, { type: "openConfirm" }, { type: "save" }],
        phase: { kind: "saving", edits: [{ rollCallId: 102, studentId: 1, expectedMarkId: present.id, markId: absent.id }] },
        pending: 1,
        guards: true,
      },
      {
        label: "the popup can't be closed while saving",
        events: [...edited, { type: "openConfirm" }, { type: "save" }, { type: "closeConfirm" }],
        phase: { kind: "saving", edits: [{ rollCallId: 102, studentId: 1, expectedMarkId: present.id, markId: absent.id }] },
        pending: 1,
        guards: true,
      },
      {
        label: "a saved session returns to viewing",
        events: [...edited, { type: "openConfirm" }, { type: "save" }, { type: "saveSucceeded" }],
        phase: { kind: "viewing" },
        pending: 0,
        guards: false,
      },
      {
        label: "a failed save keeps the edits and shows the error",
        events: [...edited, { type: "openConfirm" }, { type: "save" }, { type: "saveFailed", error: "boom" }],
        phase: { kind: "confirming" },
        pending: 1,
        saveError: "boom",
        guards: true,
      },
      {
        label: "Back to editing drops the error",
        events: [...edited, { type: "openConfirm" }, { type: "save" }, { type: "saveFailed", error: "boom" }, { type: "closeConfirm" }],
        phase: { kind: "editing" },
        pending: 1,
        guards: true,
      },
      {
        label: "a conflict names the conflicting pending changes",
        events: conflicted,
        phase: { kind: "conflict", conflicts: [{ rollCallId: 102, studentId: 1 }, { rollCallId: 999, studentId: 9 }] },
        pending: 1,
        guards: true,
        conflicts: [adaConflict],
      },
      { label: "Back to editing after a conflict keeps the edits", events: [...conflicted, { type: "closeConfirm" }], phase: { kind: "editing" }, pending: 1, guards: true },
      { label: "Reload after a conflict drops the edits", events: [...conflicted, { type: "reload" }], phase: { kind: "viewing" }, pending: 0, guards: false },
      { label: "Cancel without pending edits leaves at once", events: [{ type: "enter" }, { type: "exit" }], phase: { kind: "viewing" }, pending: 0, guards: false },
      { label: "Cancel with pending edits asks first", events: [...edited, { type: "exit" }], phase: { kind: "discarding", intent: { kind: "exit" }, resume: { kind: "editing" } }, pending: 1, guards: true },
      { label: "Escape on a cell asks first", events: [...edited, escape], phase: { kind: "discarding", intent: { kind: "exit" }, resume: { kind: "editing" } }, pending: 1, guards: true },
      {
        label: "Escape elsewhere asks first",
        events: [...edited, { type: "globalKey", input: { ...baseKey, key: "Escape" } }],
        phase: { kind: "discarding", intent: { kind: "exit" }, resume: { kind: "editing" } },
        pending: 1,
        guards: true,
      },
      {
        label: "leaving with pending edits asks first",
        events: [...edited, { type: "navigate", href: "/en/attendance/102" }],
        phase: { kind: "discarding", intent: { kind: "navigate", href: "/en/attendance/102" }, resume: { kind: "editing" } },
        pending: 1,
        guards: true,
      },
      { label: "leaving without pending edits goes at once", events: [{ type: "enter" }, { type: "navigate", href: "/x" }], phase: { kind: "viewing" }, pending: 0, guards: false },
      {
        label: "a link while confirming asks first",
        events: [...edited, { type: "openConfirm" }, link],
        phase: { kind: "discarding", intent: linkIntent, resume: { kind: "confirming" } },
        pending: 1,
        guards: true,
      },
      { label: "Keep editing after a link returns to the confirmation", events: [...edited, { type: "openConfirm" }, link, { type: "keepEditing" }], phase: { kind: "confirming" }, pending: 1, guards: true },
      { label: "Discard after a link while confirming drops the edits", events: [...edited, { type: "openConfirm" }, link, { type: "confirmDiscard" }], phase: { kind: "viewing" }, pending: 0, guards: false },
      {
        label: "a link while saving asks first",
        events: [...edited, { type: "openConfirm" }, { type: "save" }, link],
        phase: { kind: "discarding", intent: linkIntent, resume: { kind: "saving", edits: [{ rollCallId: 102, studentId: 1, expectedMarkId: present.id, markId: absent.id }] } },
        pending: 1,
        guards: true,
      },
      { label: "a save that lands while asking returns to viewing", events: [...edited, { type: "openConfirm" }, { type: "save" }, link, { type: "saveSucceeded" }], phase: { kind: "viewing" }, pending: 0, guards: false },
      {
        label: "a save that fails while asking keeps asking over the error",
        events: [...edited, { type: "openConfirm" }, { type: "save" }, link, { type: "saveFailed", error: "boom" }],
        phase: { kind: "discarding", intent: linkIntent, resume: { kind: "confirming" } },
        pending: 1,
        saveError: "boom",
        guards: true,
      },
      {
        label: "a save that conflicts while asking keeps asking over the conflict",
        events: [...edited, { type: "openConfirm" }, { type: "save" }, link, { type: "saveConflicted", conflicts: [{ rollCallId: 102, studentId: 1 }] }],
        phase: { kind: "discarding", intent: linkIntent, resume: { kind: "conflict", conflicts: [{ rollCallId: 102, studentId: 1 }] } },
        pending: 1,
        guards: true,
        conflicts: [adaConflict],
      },
      {
        label: "a link after a conflict asks first",
        events: [...conflicted, link],
        phase: { kind: "discarding", intent: linkIntent, resume: { kind: "conflict", conflicts: [{ rollCallId: 102, studentId: 1 }, { rollCallId: 999, studentId: 9 }] } },
        pending: 1,
        guards: true,
        conflicts: [adaConflict],
      },
      { label: "Keep editing returns to editing", events: [...edited, escape, { type: "keepEditing" }], phase: { kind: "editing" }, pending: 1, guards: true },
      { label: "Discard drops the edits", events: [...edited, escape, { type: "confirmDiscard" }], phase: { kind: "viewing" }, pending: 0, guards: false },
    ])("$label", ({ events, phase, pending, saveError = null, guards, conflicts = null }) => {
      const state = run(events);
      expect({ phase: state.phase, pending: pendingCount(state), saveError: state.saveError, guards: guardsLeave(state), conflicts: conflictDetails(state) }).toEqual({
        phase,
        pending,
        saveError,
        guards,
        conflicts,
      });
    });

    it("marks the conflicting cells", () => {
      const state = run(conflicted);
      expect([ada102, cem102].map((coord) => cellView(state, coord).conflicted)).toEqual([true, false]);
    });
  });

  it("lists pending changes by Roll call, oldest first, students in section order", () => {
    const state = run([
      { type: "enter" },
      { type: "selectCell", coord: cem102 },
      { type: "applyMark", markId: present.id },
      { type: "selectCell", coord: ben101 },
      { type: "applyMark", markId: late.id },
      { type: "selectCell", coord: ada101 },
      { type: "applyMark", markId: null },
    ]);
    expect(diff(state)).toEqual({
      totalChanges: 3,
      rollCalls: [
        {
          rollCallId: 101,
          day: "2026-12-01",
          startedAt: "2026-12-01T08:00:00Z",
          title: "Morning",
          changes: [
            { studentId: 1, studentName: "Ada Lovelace", isActive: true, oldMarkId: present.id, newMarkId: null, conflicted: false },
            { studentId: 2, studentName: "Ben Franklin", isActive: false, oldMarkId: retiredUsed.id, newMarkId: late.id, conflicted: false },
          ],
        },
        {
          rollCallId: 102,
          day: "2026-12-02",
          startedAt: "2026-12-02T20:00:00Z",
          title: "Evening",
          changes: [{ studentId: 3, studentName: "Cem Kaya", isActive: true, oldMarkId: absent.id, newMarkId: present.id, conflicted: false }],
        },
      ],
    });
  });

  describe("preview", () => {
    it("is only shown while editing", () => {
      expect(preview(initialSession(matrix, sections, FILTER))).toBeNull();
    });

    it("lays pending edits over the student, section, Roll call and overall rates", () => {
      const state = run([{ type: "enter" }, { type: "selectCell", coord: cem101 }, { type: "applyMark", markId: present.id }]);
      const live = preview(state);
      // Cem: unmarked -> present on 101, absent on 102.
      expect({
        cem: live?.sections[1].students[0].rate,
        averages: live?.sections.map((s) => s.average),
        rollCalls: live?.rollCallRates,
        overall: live?.overallAverage,
      }).toEqual({ cem: { percent: 50, counted: 2 }, averages: [75, 50], rollCalls: { 101: 250 / 3, 102: 50 }, overall: 200 / 3 });
    });

    it("keeps the pre-edit row order even when live rates invert it", () => {
      const rateSorted: ReportSection[] = [{ ...sections[0], students: [sections[0].students[1], sections[0].students[0]] }, sections[1]];
      const state = run(
        [
          { type: "enter" },
          { type: "selectCell", coord: ben101 },
          { type: "applyMark", markId: present.id },
          { type: "selectCell", coord: ada101 },
          { type: "applyMark", markId: absent.id },
          { type: "selectCell", coord: ada102 },
          { type: "applyMark", markId: absent.id },
        ],
        initialSession(matrix, rateSorted, FILTER),
      );
      const section = preview(state)?.sections[0];
      expect({ students: section?.students.map((st) => ({ id: st.studentId, rate: st.rate })), average: section?.average }).toEqual({
        students: [
          { id: 2, rate: { percent: 100, counted: 1 } },
          { id: 1, rate: { percent: 0, counted: 2 } },
        ],
        average: 50,
      });
    });
  });

  describe("loaded", () => {
    // Someone else marked Cem present in the Morning Roll call.
    const reloaded: ReportMatrix = { ...matrix, cells: { ...matrix.cells, 3: { 101: present.id, 102: absent.id } } };
    const edited: ReportEditEvent[] = [{ type: "enter" }, { type: "applyMark", markId: absent.id }];

    test.each<Case & { phase: ReportEditPhase["kind"]; ada: WeightedMark; cem: WeightedMark | null }>([
      {
        label: "the same filters after a conflict reload take the new matrix",
        events: [...edited, { type: "openConfirm" }, { type: "save" }, { type: "saveConflicted", conflicts: [ada102] }, { type: "reload" }, { type: "loaded", matrix: reloaded, sections, filterKey: FILTER }],
        phase: "viewing",
        ada: present,
        cem: present,
      },
      {
        label: "the same filters while editing keep the pending edits on the new matrix",
        events: [...edited, { type: "loaded", matrix: reloaded, sections, filterKey: FILTER }],
        phase: "editing",
        ada: absent,
        cem: present,
      },
      {
        label: "other filters start a fresh view",
        events: [...edited, { type: "loaded", matrix: reloaded, sections, filterKey: "other" }],
        phase: "viewing",
        ada: present,
        cem: present,
      },
    ])("$label", ({ events, phase, ada, cem }) => {
      const state = run(events);
      expect({ phase: state.phase.kind, ada: cellView(state, ada102).mark, cem: cellView(state, cem101).mark }).toEqual({ phase, ada, cem });
    });
  });
});
