// The Report's edit session (Spec #237, #238, #239, #253): pure and client-safe. One reducer owns
// Edit mode on the Report matrix: the selected cell, pending edits, undo/redo, and the save cycle
// (confirm, save, conflict, failure, discard, leave guard, filter reset) as one `phase`. Events in,
// selectors out; `useReportEditSession` (report page) only runs the side effects and feeds their
// outcomes back as `saveSucceeded` / `saveConflicted` / `saveFailed`.
import type { WeightedMark } from "./lists";
import { nextMark } from "./marking";
import type { RateCell } from "./rate";
import { rateReport, type ReportMatrix, type ReportSection } from "./report-model";

export type MatrixCellCoord = {
  studentId: number;
  rollCallId: number;
};

/** Local unpersisted overrides keyed by `studentId -> rollCallId -> markId | null`. */
export type MatrixCellOverrides = Record<number, Record<number, number | null>>;

type HistoryEntry = {
  coord: MatrixCellCoord;
  prevMarkId: number | null;
  nextMarkId: number | null;
};

/** One cell the save sends: the mark it had when loaded and the mark it should get. */
export type BatchEditPayloadItem = {
  rollCallId: number;
  studentId: number;
  expectedMarkId: number | null;
  markId: number | null;
};

/** Leaving Edit mode with pending edits: back to viewing (`exit`) or to another page (`navigate`). */
export type DiscardIntent = { kind: "exit" } | { kind: "navigate"; href: string };

/** An Edit-mode phase the discard question can be asked over, and returns to on "Keep editing". */
export type ReportEditActivePhase =
  | { kind: "editing" }
  | { kind: "confirming" }
  | { kind: "saving"; edits: readonly BatchEditPayloadItem[] }
  | { kind: "conflict"; conflicts: readonly MatrixCellCoord[] };

/**
 * Where Edit mode is. Only `editing` takes cell and key events. `saving` holds the edits being
 * saved; `conflict` the cells someone else changed in the meantime. `discarding` asks before
 * dropping pending edits, over the phase it was asked from (`resume`): a guarded link can be
 * clicked while the confirmation is open or a save is in flight, and that save still lands.
 */
export type ReportEditPhase =
  | { kind: "viewing" }
  | ReportEditActivePhase
  | { kind: "discarding"; intent: DiscardIntent; resume: ReportEditActivePhase };

export type ReportEditState = {
  matrix: ReportMatrix;
  sections: readonly ReportSection[];
  /** The filters the matrix was loaded under; a different one starts a fresh view. */
  filterKey: string;
  phase: ReportEditPhase;
  selectedCell: MatrixCellCoord | null;
  overrides: MatrixCellOverrides;
  undoStack: readonly HistoryEntry[];
  redoStack: readonly HistoryEntry[];
  /** The last save's error, shown while `confirming`. */
  saveError: string | null;
};

/** A key pressed in the matrix, as the client reads it off the keyboard event. */
export type MatrixKeyEventInput = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  isRtl?: boolean;
};

export type ReportEditEvent =
  /** The page (re)loaded the matrix under `filterKey`. */
  | { type: "loaded"; matrix: ReportMatrix; sections: readonly ReportSection[]; filterKey: string }
  | { type: "enter" }
  | { type: "selectCell"; coord: MatrixCellCoord }
  /** A mark (or `null` for unmarked) from the mark bar, for the selected cell. */
  | { type: "applyMark"; markId: number | null }
  /** A key pressed on a matrix cell. */
  | { type: "cellKey"; input: MatrixKeyEventInput }
  /** A key pressed anywhere else on the page while editing. */
  | { type: "globalKey"; input: MatrixKeyEventInput }
  /** Cancel or Escape: leave Edit mode, asking first when there are pending edits. */
  | { type: "exit" }
  /** A filter change or link: leave for `href`, asking first when there are pending edits. */
  | { type: "navigate"; href: string }
  | { type: "keepEditing" }
  | { type: "confirmDiscard" }
  | { type: "openConfirm" }
  | { type: "closeConfirm" }
  | { type: "save" }
  | { type: "saveSucceeded" }
  | { type: "saveConflicted"; conflicts: readonly MatrixCellCoord[] }
  | { type: "saveFailed"; error: string }
  /** Reload after a conflict: drop the pending edits and take the fresh matrix. */
  | { type: "reload" };

export type DiffChange = {
  studentId: number;
  studentName: string;
  isActive: boolean;
  oldMarkId: number | null;
  newMarkId: number | null;
  /** Someone else changed this cell since it was loaded (only after a conflicted save). */
  conflicted: boolean;
};

export type RollCallDiffGroup = {
  rollCallId: number;
  day: string;
  startedAt: string;
  title: string | null;
  changes: DiffChange[];
};

export type MatrixEditDiff = {
  totalChanges: number;
  rollCalls: RollCallDiffGroup[];
};

export type MatrixConflictCell = {
  rollCallId: number;
  studentId: number;
  studentName: string;
  rollCallTitle: string | null;
  startedAt: string;
};

export type MatrixLivePreview = {
  sections: ReportSection[];
  rollCallRates: Record<number, number | null>;
  overallAverage: number | null;
};

/** What one matrix cell shows: `mark` is undefined when the student wasn't in the Roll call, null when unmarked. */
export type MatrixCellView = {
  mark: WeightedMark | null | undefined;
  dirty: boolean;
  editable: boolean;
  selected: boolean;
  conflicted: boolean;
};

export type MatrixMoveDirection = "up" | "down" | "left" | "right";

export type MatrixKeyIntent =
  | { type: "move"; direction: MatrixMoveDirection }
  | { type: "applyMark"; markId: number | null }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "cancel" }
  | { type: "noop" }
  | { type: "passthrough" };

export type GlobalEditKeyIntent = "undo" | "redo" | "cancel" | null;

// ---------------------------------------------------------------------------------------------
// Session

/** A fresh, read-only session over the loaded matrix. */
export function initialSession(
  matrix: ReportMatrix,
  sections: readonly ReportSection[],
  filterKey: string,
): ReportEditState {
  return {
    matrix,
    sections,
    filterKey,
    phase: { kind: "viewing" },
    selectedCell: null,
    overrides: {},
    undoStack: [],
    redoStack: [],
    saveError: null,
  };
}

/** The edit session's reducer: every Edit-mode transition, pure. */
export function reportEditSession(state: ReportEditState, event: ReportEditEvent): ReportEditState {
  const { phase } = state;
  switch (event.type) {
    case "loaded":
      if (event.filterKey !== state.filterKey) {
        return initialSession(event.matrix, event.sections, event.filterKey);
      }
      return { ...state, matrix: event.matrix, sections: event.sections };

    case "enter":
      if (phase.kind !== "viewing") return state;
      return {
        ...discardEditSession(state),
        phase: { kind: "editing" },
        selectedCell: initialSelectedCell(state.matrix, state.sections),
      };

    case "selectCell":
      if (phase.kind !== "editing") return state;
      return { ...state, selectedCell: event.coord };

    case "applyMark":
      if (phase.kind !== "editing" || !state.selectedCell) return state;
      return applyCellMark(state, state.selectedCell, event.markId);

    case "cellKey":
      return applyMatrixKeyIntent(state, event.input);

    case "globalKey": {
      if (phase.kind !== "editing") return state;
      const intent = globalKeyIntent(event.input);
      if (intent === "undo") return undoEdit(state);
      if (intent === "redo") return redoEdit(state);
      if (intent === "cancel") return resolveDiscardAction(state, { kind: "exit" });
      return state;
    }

    case "exit":
      if (phase.kind !== "editing") return state;
      return resolveDiscardAction(state, { kind: "exit" });

    // A filter change or a guarded link leaves from any Edit-mode phase, as the leave guard is on
    // whenever edits are pending.
    case "navigate":
      if (phase.kind === "viewing") return state;
      return resolveDiscardAction(state, { kind: "navigate", href: event.href });

    case "keepEditing":
      if (phase.kind !== "discarding") return state;
      return { ...state, phase: phase.resume };

    case "confirmDiscard":
      if (phase.kind !== "discarding") return state;
      return discardEditSession(state);

    case "openConfirm":
      if (phase.kind !== "editing" || pendingCount(state) === 0) return state;
      return { ...state, phase: { kind: "confirming" }, saveError: null };

    case "closeConfirm":
      if (phase.kind !== "confirming" && phase.kind !== "conflict") return state;
      return { ...state, phase: { kind: "editing" }, saveError: null };

    case "save": {
      if (phase.kind !== "confirming") return state;
      const edits = buildBatchEditsPayload(state);
      if (edits.length === 0) return { ...state, phase: { kind: "editing" } };
      return { ...state, phase: { kind: "saving", edits }, saveError: null };
    }

    case "saveSucceeded":
      if (shownPhase(state).kind !== "saving") return state;
      return discardEditSession(state);

    case "saveConflicted":
      if (shownPhase(state).kind !== "saving") return state;
      return withShownPhase(state, { kind: "conflict", conflicts: event.conflicts });

    case "saveFailed":
      if (shownPhase(state).kind !== "saving") return state;
      return { ...withShownPhase(state, { kind: "confirming" }), saveError: event.error };

    case "reload":
      if (phase.kind !== "conflict") return state;
      return discardEditSession(state);
  }
}

/** Back to viewing with every pending edit and its history dropped. */
function discardEditSession(state: ReportEditState): ReportEditState {
  return initialSession(state.matrix, state.sections, state.filterKey);
}

/** Leaves at once when nothing is pending, otherwise asks first over the current phase. */
function resolveDiscardAction(state: ReportEditState, intent: DiscardIntent): ReportEditState {
  const resume = shownPhase(state);
  if (resume.kind === "viewing") return state;
  if (pendingCount(state) > 0) return { ...state, phase: { kind: "discarding", intent, resume } };
  return discardEditSession(state);
}

/** Replaces the phase under the discard question, or the phase itself when nothing is asked. */
function withShownPhase(state: ReportEditState, next: ReportEditActivePhase): ReportEditState {
  const { phase } = state;
  return { ...state, phase: phase.kind === "discarding" ? { ...phase, resume: next } : next };
}

// ---------------------------------------------------------------------------------------------
// Selectors

/** True in Edit mode, whatever its phase. */
export const isEditing = (state: Pick<ReportEditState, "phase">) => state.phase.kind !== "viewing";

/**
 * The phase the page shows under a discard question: the confirmation stays open beneath it while
 * a save is in flight or after a conflict. Otherwise the phase itself.
 */
export function shownPhase(state: Pick<ReportEditState, "phase">): Exclude<ReportEditPhase, { kind: "discarding" }> {
  const { phase } = state;
  return phase.kind === "discarding" ? phase.resume : phase;
}

/** Number of cells whose pending mark differs from the loaded one. */
export function pendingCount(state: ReportEditState): number {
  let count = 0;
  for (const [studentKey, rcMap] of Object.entries(state.overrides)) {
    const studentId = Number(studentKey);
    for (const rollCallKey of Object.keys(rcMap)) {
      if (isCellDirty(state, { studentId, rollCallId: Number(rollCallKey) })) count += 1;
    }
  }
  return count;
}

/** True while leaving the page would lose pending edits. */
export function guardsLeave(state: ReportEditState): boolean {
  return isEditing(state) && pendingCount(state) > 0;
}

/** Active Roll call marks in list order; retired marks are never offered or assignable. */
export function activeMarks(marks: readonly WeightedMark[]): WeightedMark[] {
  return marks.filter((m) => m.retiredAt === null);
}

/** One cell as the matrix shows it. */
export function cellView(state: ReportEditState, coord: MatrixCellCoord): MatrixCellView {
  const markId = effectiveCellMark(state, coord);
  const { selectedCell } = state;
  const phase = shownPhase(state);
  return {
    mark: markId === undefined ? undefined : markId === null ? null : (state.matrix.marks.find((m) => m.id === markId) ?? null),
    dirty: isCellDirty(state, coord),
    editable: markId !== undefined,
    selected: selectedCell?.studentId === coord.studentId && selectedCell?.rollCallId === coord.rollCallId,
    conflicted:
      phase.kind === "conflict" &&
      phase.conflicts.some((c) => c.studentId === coord.studentId && c.rollCallId === coord.rollCallId),
  };
}

/**
 * Every pending change for the confirmation popup, grouped by Roll call oldest -> newest, students
 * in section order.
 */
export function diff(state: ReportEditState): MatrixEditDiff {
  const { matrix, overrides } = state;
  const orderedStudents = state.sections.flatMap((s) => s.students);
  const rollCalls: RollCallDiffGroup[] = [];
  let totalChanges = 0;

  for (const rc of matrix.rollCalls) {
    const changes: DiffChange[] = [];
    for (const student of orderedStudents) {
      const coord = { studentId: student.studentId, rollCallId: rc.id };
      if (!isCellDirty(state, coord)) continue;
      changes.push({
        studentId: student.studentId,
        studentName: student.name,
        isActive: student.isActive,
        oldMarkId: matrix.cells[student.studentId][rc.id],
        newMarkId: overrides[student.studentId][rc.id],
        conflicted: cellView(state, coord).conflicted,
      });
    }
    if (changes.length > 0) {
      totalChanges += changes.length;
      rollCalls.push({ rollCallId: rc.id, day: rc.day, startedAt: rc.startedAt, title: rc.title, changes });
    }
  }

  return { totalChanges, rollCalls };
}

/**
 * After a conflicted save, every pending change someone else got to first, in the popup's order;
 * null otherwise.
 */
export function conflictDetails(state: ReportEditState): MatrixConflictCell[] | null {
  if (shownPhase(state).kind !== "conflict") return null;
  return diff(state).rollCalls.flatMap((rc) =>
    rc.changes
      .filter((c) => c.conflicted)
      .map((c) => ({
        rollCallId: rc.rollCallId,
        studentId: c.studentId,
        studentName: c.studentName,
        rollCallTitle: rc.title,
        startedAt: rc.startedAt,
      })),
  );
}

/**
 * The live preview while editing (null while viewing): pending edits laid over the loaded cells,
 * then every student, Group section, Roll call footer and overall rate from the Attendance rate
 * module (rate.ts, ADR 0010), keeping the pre-edit student row order.
 */
export function preview(state: ReportEditState): MatrixLivePreview | null {
  if (!isEditing(state)) return null;
  const { matrix, sections } = state;
  const cells: RateCell[] = [];
  for (const section of sections) {
    for (const { studentId } of section.students) {
      for (const { id: rollCallId } of matrix.rollCalls) {
        const markId = effectiveCellMark(state, { studentId, rollCallId });
        if (markId !== undefined) cells.push({ studentId, rollCallId, markId });
      }
    }
  }

  return rateReport({ cells, marks: matrix.marks, sections, rollCalls: matrix.rollCalls });
}

function normalizeShortcutChar(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const normalized = trimmed.normalize("NFC").toLowerCase().normalize("NFC");
  return [...normalized][0] ?? "";
}

/** First character of a mark's `code` (NFC-normalized, lowercased): its keyboard shortcut. */
export function shortcutKeyForMark(mark: { code: string }): string {
  return normalizeShortcutChar(mark.code);
}

/**
 * Global Edit-mode shortcuts (`Escape`, `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y`), ignoring
 * IME compositions and `Alt` chords. The client uses it to decide which keys to claim before it
 * sends them as `globalKey`.
 */
export function globalKeyIntent(
  input: Pick<MatrixKeyEventInput, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing">,
): GlobalEditKeyIntent {
  if (input.isComposing) return null;
  const mod = (input.ctrlKey || input.metaKey) && !input.altKey;
  if (mod) {
    const lower = input.key.toLowerCase();
    if (lower === "z" && !input.shiftKey) return "undo";
    if ((lower === "z" && input.shiftKey) || (lower === "y" && !input.shiftKey)) return "redo";
    return null;
  }
  if (input.altKey) return null;
  if (input.key === "Escape") return "cancel";
  return null;
}

/**
 * What a key on a matrix cell does, so the client knows whether to claim the keyboard event.
 * Outside `editing` and during IME composition every key passes through; `Tab` passes through so
 * focus leaves the grid; mark keys on a "Not in Roll call" cell are claimed but do nothing.
 */
export function cellKeyIntent(state: ReportEditState, input: MatrixKeyEventInput): MatrixKeyIntent {
  if (state.phase.kind !== "editing" || input.isComposing) return { type: "passthrough" };

  const global = globalKeyIntent(input);
  if (global) return { type: global };
  if (input.ctrlKey || input.metaKey || input.altKey) return { type: "passthrough" };

  if (input.key === "Tab") return { type: "passthrough" };

  const arrowDir = ARROW_DIRECTION[input.key];
  if (arrowDir) return { type: "move", direction: arrowDir };
  if (input.key === "Enter") return { type: "move", direction: input.shiftKey ? "up" : "down" };

  const isSpace = input.key === " ";
  const isClear = input.key === "Backspace" || input.key === "Delete";
  const marks = state.matrix.marks;

  if (!state.selectedCell || !isCellEditable(state.matrix, state.selectedCell)) {
    if (isSpace || isClear || cycleMarkByKey(marks, null, input.key) !== undefined) return { type: "noop" };
    return { type: "passthrough" };
  }

  const current = effectiveCellMark(state, state.selectedCell) ?? null;

  if (isSpace) {
    const next = nextMark(current, marks);
    return next === current ? { type: "noop" } : { type: "applyMark", markId: next };
  }
  if (isClear) {
    return current === null ? { type: "noop" } : { type: "applyMark", markId: null };
  }

  const matched = cycleMarkByKey(marks, current, input.key);
  if (matched === undefined) return { type: "passthrough" };
  return matched === current ? { type: "noop" } : { type: "applyMark", markId: matched };
}

// ---------------------------------------------------------------------------------------------
// Internals

const ARROW_DIRECTION: Record<string, MatrixMoveDirection> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/**
 * The next active mark for a printable key: cycles through the active marks whose shortcut is that
 * character (never through unmarked); undefined when none matches.
 */
function cycleMarkByKey(marks: readonly WeightedMark[], currentMarkId: number | null, key: string): number | undefined {
  const nfc = key.normalize("NFC");
  if ([...nfc].length !== 1 || nfc.trim().length === 0) return undefined;
  const target = normalizeShortcutChar(nfc);
  if (!target) return undefined;

  const matching = marks.filter((m) => m.retiredAt === null && shortcutKeyForMark(m) === target);
  if (matching.length === 0) return undefined;
  const idx = matching.findIndex((m) => m.id === currentMarkId);
  return matching[(idx + 1) % matching.length].id;
}

/** Top student's cell in the latest (rightmost) Roll call column, or null when there is none. */
function initialSelectedCell(matrix: ReportMatrix, sections: readonly ReportSection[]): MatrixCellCoord | null {
  const lastRollCall = matrix.rollCalls[matrix.rollCalls.length - 1];
  if (!lastRollCall) return null;
  for (const section of sections) {
    const firstStudent = section.students[0];
    if (firstStudent) return { studentId: firstStudent.studentId, rollCallId: lastRollCall.id };
  }
  return null;
}

/** True iff the student was in that Roll call (missing key = "Not in Roll call", read-only). */
function isCellEditable(matrix: ReportMatrix, coord: MatrixCellCoord): boolean {
  const row = matrix.cells[coord.studentId];
  return row !== undefined && Object.hasOwn(row, coord.rollCallId);
}

/** The pending mark if any, else the loaded one; undefined when not in the Roll call. */
function effectiveCellMark(state: ReportEditState, coord: MatrixCellCoord): number | null | undefined {
  if (!isCellEditable(state.matrix, coord)) return undefined;
  const studentOverrides = state.overrides[coord.studentId];
  if (studentOverrides && Object.hasOwn(studentOverrides, coord.rollCallId)) {
    return studentOverrides[coord.rollCallId];
  }
  return state.matrix.cells[coord.studentId][coord.rollCallId];
}

/** True iff the cell's pending mark differs from the loaded one. */
function isCellDirty(state: ReportEditState, coord: MatrixCellCoord): boolean {
  if (!isCellEditable(state.matrix, coord)) return false;
  const studentOverrides = state.overrides[coord.studentId];
  if (!studentOverrides || !Object.hasOwn(studentOverrides, coord.rollCallId)) return false;
  return studentOverrides[coord.rollCallId] !== state.matrix.cells[coord.studentId][coord.rollCallId];
}

function setCellOverride(
  matrix: ReportMatrix,
  overrides: MatrixCellOverrides,
  coord: MatrixCellCoord,
  targetMarkId: number | null,
): MatrixCellOverrides {
  const original = matrix.cells[coord.studentId][coord.rollCallId];
  const nextOverrides: MatrixCellOverrides = { ...overrides };
  const prevStudent = nextOverrides[coord.studentId];

  if (targetMarkId === original) {
    if (!prevStudent || !Object.hasOwn(prevStudent, coord.rollCallId)) return overrides;
    const rest = { ...prevStudent };
    delete rest[coord.rollCallId];
    if (Object.keys(rest).length === 0) {
      delete nextOverrides[coord.studentId];
    } else {
      nextOverrides[coord.studentId] = rest;
    }
    return nextOverrides;
  }

  nextOverrides[coord.studentId] = { ...prevStudent, [coord.rollCallId]: targetMarkId };
  return nextOverrides;
}

/**
 * Gives an existing Roll call cell an active mark (or unmarked). Reverting a cell to its loaded mark
 * drops it from the pending edits. "Not in Roll call" cells and retired or unknown marks are refused.
 */
function applyCellMark(state: ReportEditState, coord: MatrixCellCoord, markId: number | null): ReportEditState {
  if (!isCellEditable(state.matrix, coord)) return state;
  if (markId !== null && !activeMarks(state.matrix.marks).some((m) => m.id === markId)) return state;

  const current = effectiveCellMark(state, coord);
  if (current === undefined || current === markId) return state;

  return {
    ...state,
    overrides: setCellOverride(state.matrix, state.overrides, coord, markId),
    undoStack: [...state.undoStack, { coord, prevMarkId: current, nextMarkId: markId }],
    redoStack: [],
  };
}

/** Undoes the latest change and selects its cell, restoring even an originally retired mark. */
function undoEdit(state: ReportEditState): ReportEditState {
  const entry = state.undoStack[state.undoStack.length - 1];
  if (!entry) return state;
  return {
    ...state,
    selectedCell: entry.coord,
    overrides: setCellOverride(state.matrix, state.overrides, entry.coord, entry.prevMarkId),
    undoStack: state.undoStack.slice(0, -1),
    redoStack: [...state.redoStack, entry],
  };
}

/** Redoes the latest undone change and selects its cell. */
function redoEdit(state: ReportEditState): ReportEditState {
  const entry = state.redoStack[state.redoStack.length - 1];
  if (!entry) return state;
  return {
    ...state,
    selectedCell: entry.coord,
    overrides: setCellOverride(state.matrix, state.overrides, entry.coord, entry.nextMarkId),
    undoStack: [...state.undoStack, entry],
    redoStack: state.redoStack.slice(0, -1),
  };
}

/**
 * Moves the selection one step across student rows (skipping Group headings) and Roll call columns,
 * landing on "Not in Roll call" cells too, Left/Right following the visual (RTL) direction. Clamps.
 */
function moveSelectedCell(state: ReportEditState, direction: MatrixMoveDirection, isRtl: boolean): MatrixCellCoord | null {
  const { matrix, sections, selectedCell: current } = state;
  const studentIds = sections.flatMap((s) => s.students.map((r) => r.studentId));
  if (studentIds.length === 0 || matrix.rollCalls.length === 0) return null;
  if (!current) return initialSelectedCell(matrix, sections);

  const rowIdx = studentIds.indexOf(current.studentId);
  const colIdx = matrix.rollCalls.findIndex((rc) => rc.id === current.rollCallId);
  if (rowIdx === -1 || colIdx === -1) return initialSelectedCell(matrix, sections);

  let nextRow = rowIdx;
  let nextCol = colIdx;
  if (direction === "up") {
    nextRow = Math.max(0, rowIdx - 1);
  } else if (direction === "down") {
    nextRow = Math.min(studentIds.length - 1, rowIdx + 1);
  } else {
    const delta = (direction === "right") !== isRtl ? 1 : -1;
    nextCol = Math.max(0, Math.min(matrix.rollCalls.length - 1, colIdx + delta));
  }

  return { studentId: studentIds[nextRow], rollCallId: matrix.rollCalls[nextCol].id };
}

function applyMatrixKeyIntent(state: ReportEditState, input: MatrixKeyEventInput): ReportEditState {
  const intent = cellKeyIntent(state, input);
  switch (intent.type) {
    case "move": {
      const next = moveSelectedCell(state, intent.direction, Boolean(input.isRtl));
      if (
        !next ||
        (next.studentId === state.selectedCell?.studentId && next.rollCallId === state.selectedCell?.rollCallId)
      ) {
        return state;
      }
      return { ...state, selectedCell: next };
    }
    case "applyMark":
      return state.selectedCell ? applyCellMark(state, state.selectedCell, intent.markId) : state;
    case "undo":
      return undoEdit(state);
    case "redo":
      return redoEdit(state);
    case "cancel":
      return resolveDiscardAction(state, { kind: "exit" });
    case "noop":
    case "passthrough":
      return state;
  }
}

/** The save's payload: every pending change with the mark it had when loaded, oldest Roll call first. */
function buildBatchEditsPayload(state: ReportEditState): BatchEditPayloadItem[] {
  const { matrix, overrides } = state;
  const items: BatchEditPayloadItem[] = [];
  for (const rc of matrix.rollCalls) {
    for (const [studentKey, rcMap] of Object.entries(overrides)) {
      const studentId = Number(studentKey);
      if (!Object.hasOwn(rcMap, rc.id)) continue;
      if (!isCellDirty(state, { studentId, rollCallId: rc.id })) continue;
      items.push({
        rollCallId: rc.id,
        studentId,
        expectedMarkId: matrix.cells[studentId][rc.id],
        markId: rcMap[rc.id],
      });
    }
  }
  return items;
}
