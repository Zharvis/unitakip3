// Pure, client-safe batch editing session model for the Attendance Report matrix (Spec #237, #238, #239).
import type { WeightedMark } from "./lists";
import { nextMark } from "./marking";
import { averageRates, rateOf, type Rate } from "./rate";
import type { ReportRow, ReportSection } from "./report";
import type { ReportMatrix } from "./report-matrix";

export type MatrixCellCoord = {
  studentId: number;
  rollCallId: number;
};

/** Local unpersisted overrides keyed by `studentId -> rollCallId -> markId | null`. */
export type MatrixCellOverrides = Record<number, Record<number, number | null>>;

export type MatrixEditHistoryEntry = {
  coord: MatrixCellCoord;
  prevMarkId: number | null;
  nextMarkId: number | null;
};

export type MatrixEditSession = {
  isEditing: boolean;
  selectedCell: MatrixCellCoord | null;
  overrides: MatrixCellOverrides;
  undoStack: readonly MatrixEditHistoryEntry[];
  redoStack: readonly MatrixEditHistoryEntry[];
};

export type DiffChange = {
  studentId: number;
  studentName: string;
  isActive: boolean;
  oldMarkId: number | null;
  newMarkId: number | null;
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

export type BatchEditPayloadItem = {
  rollCallId: number;
  studentId: number;
  expectedMarkId: number | null;
  markId: number | null;
};

export type MatrixConflictCell = {
  rollCallId: number;
  studentId: number;
  studentName: string;
  rollCallTitle: string | null;
  startedAt: string;
};

export type MatrixConflictDetails = {
  conflictKeys: Set<string>;
  items: MatrixConflictCell[];
};

export type MatrixLivePreview = {
  sections: ReportSection[];
  rollCallRates: Record<number, number | null>;
  overallAverage: number | null;
};

export type DiscardIntent = { kind: "exit" } | { kind: "navigate"; href: string };

export type DiscardDecision =
  | { action: "proceed"; nextSession: MatrixEditSession }
  | { action: "confirm"; intent: DiscardIntent };

/** Active Roll call marks in list order; retired marks are never offered or assignable. */
export function activeMatrixMarks(marks: readonly WeightedMark[]): WeightedMark[] {
  return marks.filter((m) => m.retiredAt === null);
}

function normalizeShortcutChar(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const normalized = trimmed.normalize("NFC").toLowerCase().normalize("NFC");
  return [...normalized][0] ?? "";
}

/** First character of a mark's configured `code` (NFC-normalized, lowercased), used for keyboard shortcut display & matching. */
export function shortcutKeyForMark(mark: { code: string }): string {
  return normalizeShortcutChar(mark.code);
}

/**
 * Resolves the next active mark ID when pressing a single character key on an editable cell.
 * Cycles through all active marks sharing the same NFC-normalized starting character in list order
 * (without passing through unmarked), stays idempotent when only one active mark matches, and
 * returns `undefined` when no active mark matches or `key` is not a single printable character.
 */
export function cycleMarkByKey(
  marks: readonly WeightedMark[],
  currentMarkId: number | null,
  key: string,
): number | undefined {
  const nfc = key.normalize("NFC");
  if ([...nfc].length !== 1 || nfc.trim().length === 0) return undefined;
  const target = normalizeShortcutChar(nfc);
  if (!target) return undefined;

  const matching = activeMatrixMarks(marks).filter((m) => shortcutKeyForMark(m) === target);
  if (matching.length === 0) return undefined;
  const idx = matching.findIndex((m) => m.id === currentMarkId);
  return matching[(idx + 1) % matching.length].id;
}

/**
 * Cycles through all active marks in list order, then unmarked (`null`), then wraps to the first
 * active mark. Stepping from a retired mark lands on the next active mark (or unmarked) cleanly.
 */
export function cycleMarkBySpace(
  marks: readonly WeightedMark[],
  currentMarkId: number | null,
): number | null {
  return nextMark(currentMarkId, marks);
}

/** Top student's cell in the latest (rightmost) Roll call column, or null when the matrix has none. */
export function initialSelectedCell(
  matrix: ReportMatrix,
  sections: readonly ReportSection[],
): MatrixCellCoord | null {
  const lastRollCall = matrix.rollCalls[matrix.rollCalls.length - 1];
  if (!lastRollCall) return null;
  for (const section of sections) {
    const firstStudent = section.students[0];
    if (firstStudent) {
      return { studentId: firstStudent.studentId, rollCallId: lastRollCall.id };
    }
  }
  return null;
}

/** Creates a fresh edit session (read-only by default, or editing with initial rightmost-top selection). */
export function createEditSession(
  matrix: ReportMatrix,
  sections: readonly ReportSection[],
  isEditing = false,
): MatrixEditSession {
  return {
    isEditing,
    selectedCell: isEditing ? initialSelectedCell(matrix, sections) : null,
    overrides: {},
    undoStack: [],
    redoStack: [],
  };
}

/** True iff the student was actually a participant in that Roll call (missing key = "Not in Roll call", read-only). */
export function isCellEditable(matrix: ReportMatrix, coord: MatrixCellCoord): boolean {
  const row = matrix.cells[coord.studentId];
  return row !== undefined && Object.hasOwn(row, coord.rollCallId);
}

/** Returns the effective mark (local override if present, else loaded mark), or `undefined` if not in Roll call. */
export function effectiveCellMark(
  matrix: ReportMatrix,
  overrides: MatrixCellOverrides,
  coord: MatrixCellCoord,
): number | null | undefined {
  if (!isCellEditable(matrix, coord)) return undefined;
  const studentOverrides = overrides[coord.studentId];
  if (studentOverrides && Object.hasOwn(studentOverrides, coord.rollCallId)) {
    return studentOverrides[coord.rollCallId];
  }
  return matrix.cells[coord.studentId][coord.rollCallId];
}

/** True iff the cell has a pending net change different from its originally loaded mark. */
export function isCellDirty(
  matrix: ReportMatrix,
  overrides: MatrixCellOverrides,
  coord: MatrixCellCoord,
): boolean {
  if (!isCellEditable(matrix, coord)) return false;
  const studentOverrides = overrides[coord.studentId];
  if (!studentOverrides || !Object.hasOwn(studentOverrides, coord.rollCallId)) return false;
  return studentOverrides[coord.rollCallId] !== matrix.cells[coord.studentId][coord.rollCallId];
}

/** Total number of pending net cell changes across all students and Roll calls. */
export function pendingEditCount(matrix: ReportMatrix, overrides: MatrixCellOverrides): number {
  let count = 0;
  for (const [studentKey, rcMap] of Object.entries(overrides)) {
    const studentId = Number(studentKey);
    for (const rollCallKey of Object.keys(rcMap)) {
      if (isCellDirty(matrix, overrides, { studentId, rollCallId: Number(rollCallKey) })) {
        count += 1;
      }
    }
  }
  return count;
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

  nextOverrides[coord.studentId] = {
    ...prevStudent,
    [coord.rollCallId]: targetMarkId,
  };
  return nextOverrides;
}

/**
 * Applies an active mark (or `null` for unmarked) to an existing Roll call cell while editing.
 * Reverting a cell to its original loaded value clears its override and drops it from pending edits.
 * Rejects non-editing sessions, "Not in Roll call" cells, and retired/unknown marks.
 */
export function applyCellMark(
  matrix: ReportMatrix,
  session: MatrixEditSession,
  coord: MatrixCellCoord,
  markId: number | null,
): MatrixEditSession {
  if (!session.isEditing || !isCellEditable(matrix, coord)) return session;
  if (markId !== null && !activeMatrixMarks(matrix.marks).some((m) => m.id === markId)) {
    return session;
  }

  const current = effectiveCellMark(matrix, session.overrides, coord);
  if (current === undefined || current === markId) return session;

  return {
    ...session,
    overrides: setCellOverride(matrix, session.overrides, coord, markId),
    undoStack: [...session.undoStack, { coord, prevMarkId: current, nextMarkId: markId }],
    redoStack: [],
  };
}

/** True iff the edit session has at least one undoable change. */
export function canUndo(session: MatrixEditSession): boolean {
  return session.isEditing && session.undoStack.length > 0;
}

/** True iff the edit session has at least one redoable change. */
export function canRedo(session: MatrixEditSession): boolean {
  return session.isEditing && session.redoStack.length > 0;
}

/** Undoes the most recent cell change in the current Edit session, restoring even an originally retired mark. */
export function undoEdit(matrix: ReportMatrix, session: MatrixEditSession): MatrixEditSession {
  if (!canUndo(session)) return session;
  const entry = session.undoStack[session.undoStack.length - 1];
  return {
    ...session,
    selectedCell: entry.coord,
    overrides: setCellOverride(matrix, session.overrides, entry.coord, entry.prevMarkId),
    undoStack: session.undoStack.slice(0, -1),
    redoStack: [...session.redoStack, entry],
  };
}

/** Redoes the most recently undone cell change in the current Edit session. */
export function redoEdit(matrix: ReportMatrix, session: MatrixEditSession): MatrixEditSession {
  if (!canRedo(session)) return session;
  const entry = session.redoStack[session.redoStack.length - 1];
  return {
    ...session,
    selectedCell: entry.coord,
    overrides: setCellOverride(matrix, session.overrides, entry.coord, entry.nextMarkId),
    undoStack: [...session.undoStack, entry],
    redoStack: session.redoStack.slice(0, -1),
  };
}

/**
 * Groups all net pending changes chronologically by Roll call (oldest -> newest) for the
 * confirmation popup, preserving section student display order within each Roll call.
 */
export function buildEditDiff(
  matrix: ReportMatrix,
  sections: readonly ReportSection[],
  overrides: MatrixCellOverrides,
): MatrixEditDiff {
  const orderedStudents = sections.flatMap((s) => s.students);
  const rollCalls: RollCallDiffGroup[] = [];
  let totalChanges = 0;

  for (const rc of matrix.rollCalls) {
    const changes: DiffChange[] = [];
    for (const student of orderedStudents) {
      const coord = { studentId: student.studentId, rollCallId: rc.id };
      if (!isCellDirty(matrix, overrides, coord)) continue;
      const oldMarkId = matrix.cells[student.studentId][rc.id];
      const newMarkId = overrides[student.studentId][rc.id];
      changes.push({
        studentId: student.studentId,
        studentName: student.name,
        isActive: student.isActive,
        oldMarkId,
        newMarkId,
      });
    }
    if (changes.length > 0) {
      totalChanges += changes.length;
      rollCalls.push({
        rollCallId: rc.id,
        day: rc.day,
        startedAt: rc.startedAt,
        title: rc.title,
        changes,
      });
    }
  }

  return { totalChanges, rollCalls };
}

/** Returns a clean read-only session with all pending overrides and history discarded. */
export function discardEditSession(): MatrixEditSession {
  return {
    isEditing: false,
    selectedCell: null,
    overrides: {},
    undoStack: [],
    redoStack: [],
  };
}

/** True iff Edit mode has at least one pending net change and the leave guard is not bypassed. */
export function shouldGuardEditLeave(
  matrix: ReportMatrix,
  session: MatrixEditSession,
  bypassGuard = false,
): boolean {
  return session.isEditing && !bypassGuard && pendingEditCount(matrix, session.overrides) > 0;
}

/**
 * Decides whether exiting Edit mode or navigating away can proceed immediately (0 pending net
 * edits) or must prompt the user before discarding pending edits.
 */
export function resolveDiscardAction(
  matrix: ReportMatrix,
  session: MatrixEditSession,
  intent: DiscardIntent = { kind: "exit" },
): DiscardDecision {
  if (session.isEditing && pendingEditCount(matrix, session.overrides) > 0) {
    return { action: "confirm", intent };
  }
  return { action: "proceed", nextSession: discardEditSession() };
}

export type MatrixMoveDirection = "up" | "down" | "left" | "right";

/**
 * Moves cell selection one step across flattened student rows (skipping Group heading rows) and
 * chronological Roll call columns, landing on "Not in Roll call" cells without zig-zagging and
 * respecting RTL visual direction for Left/Right. Clamps at grid boundaries.
 */
export function moveSelectedCell(
  matrix: ReportMatrix,
  sections: readonly ReportSection[],
  current: MatrixCellCoord | null,
  direction: MatrixMoveDirection,
  isRtl = false,
): MatrixCellCoord | null {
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

  return {
    studentId: studentIds[nextRow],
    rollCallId: matrix.rollCalls[nextCol].id,
  };
}

export type MatrixKeyEventInput = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  isRtl?: boolean;
};

export type MatrixKeyIntent =
  | { type: "move"; direction: MatrixMoveDirection }
  | { type: "applyMark"; markId: number | null }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "cancel" }
  | { type: "noop" }
  | { type: "passthrough" };

export type MatrixKeyOutcome = {
  session: MatrixEditSession;
  intent: MatrixKeyIntent;
};

const ARROW_DIRECTION: Record<string, MatrixMoveDirection> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

export type GlobalEditKeyIntent = "undo" | "redo" | "cancel" | null;

/**
 * Resolves global Edit-mode keyboard shortcuts (`Escape`, `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`,
 * `Ctrl/Cmd+Y`) independent of cell selection, ignoring IME compositions and `Alt` chords.
 */
export function resolveGlobalEditKeyIntent(
  input: Pick<MatrixKeyEventInput, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing">,
): GlobalEditKeyIntent {
  if (input.isComposing) return null;
  const mod = (input.ctrlKey || input.metaKey) && !input.altKey;
  if (mod) {
    const lower = input.key.toLowerCase();
    if (lower === "z" && !input.shiftKey) return "undo";
    if ((lower === "z" && input.shiftKey) || (lower === "y" && !input.shiftKey)) {
      return "redo";
    }
    return null;
  }
  if (input.altKey) return null;
  if (input.key === "Escape") return "cancel";
  return null;
}

/**
 * Resolves a keyboard event on an Edit-mode matrix cell into a pure spreadsheet intent:
 * - Ignores non-editing sessions, active IME compositions, and `Ctrl`/`Cmd`/`Alt` chords (except Undo/Redo).
 * - Leaves `Tab`/`Shift+Tab` as `passthrough` so browser focus exits the grid cleanly.
 * - Treats mark-mutating keys on "Not in Roll call" cells as explicit `noop` (consumes Space/Backspace).
 */
export function resolveMatrixKeyIntent(
  matrix: ReportMatrix,
  session: Pick<MatrixEditSession, "isEditing" | "selectedCell" | "overrides">,
  input: MatrixKeyEventInput,
): MatrixKeyIntent {
  if (!session.isEditing || input.isComposing) return { type: "passthrough" };

  const globalIntent = resolveGlobalEditKeyIntent(input);
  if (globalIntent) return { type: globalIntent };
  if (input.ctrlKey || input.metaKey || input.altKey) return { type: "passthrough" };

  if (input.key === "Tab") return { type: "passthrough" };

  const arrowDir = ARROW_DIRECTION[input.key];
  if (arrowDir) return { type: "move", direction: arrowDir };
  if (input.key === "Enter") {
    return { type: "move", direction: input.shiftKey ? "up" : "down" };
  }

  const isSpace = input.key === " ";
  const isClear = input.key === "Backspace" || input.key === "Delete";

  if (!session.selectedCell || !isCellEditable(matrix, session.selectedCell)) {
    if (isSpace || isClear || cycleMarkByKey(matrix.marks, null, input.key) !== undefined) {
      return { type: "noop" };
    }
    return { type: "passthrough" };
  }

  const current = effectiveCellMark(matrix, session.overrides, session.selectedCell) ?? null;

  if (isSpace) {
    const next = cycleMarkBySpace(matrix.marks, current);
    return next === current ? { type: "noop" } : { type: "applyMark", markId: next };
  }
  if (isClear) {
    return current === null ? { type: "noop" } : { type: "applyMark", markId: null };
  }

  const matched = cycleMarkByKey(matrix.marks, current, input.key);
  if (matched === undefined) return { type: "passthrough" };
  return matched === current ? { type: "noop" } : { type: "applyMark", markId: matched };
}

/** Applies the resolved keyboard intent to the edit session, returning the updated session and intent. */
export function applyMatrixKeyIntent(
  matrix: ReportMatrix,
  sections: readonly ReportSection[],
  session: MatrixEditSession,
  input: MatrixKeyEventInput,
): MatrixKeyOutcome {
  const intent = resolveMatrixKeyIntent(matrix, session, input);
  switch (intent.type) {
    case "move": {
      const next = moveSelectedCell(
        matrix,
        sections,
        session.selectedCell,
        intent.direction,
        Boolean(input.isRtl),
      );
      if (
        !next ||
        (next.studentId === session.selectedCell?.studentId &&
          next.rollCallId === session.selectedCell?.rollCallId)
      ) {
        return { session, intent };
      }
      return { session: { ...session, selectedCell: next }, intent };
    }
    case "applyMark":
      return {
        session: session.selectedCell
          ? applyCellMark(matrix, session, session.selectedCell, intent.markId)
          : session,
        intent,
      };
    case "undo":
      return { session: undoEdit(matrix, session), intent };
    case "redo":
      return { session: redoEdit(matrix, session), intent };
    case "cancel":
    case "noop":
    case "passthrough":
      return { session, intent };
  }
}

/** Canonical key identifying a matrix cell coordinate (`studentId:rollCallId`). */
export function cellCoordKey(coord: MatrixCellCoord): string {
  return `${coord.studentId}:${coord.rollCallId}`;
}

/**
 * Matches server-returned conflict `(rollCallId, studentId)` pairs against the current confirmation
 * diff so the dialog can name every conflicting Student and Roll call title/date and highlight
 * conflicting rows in chronological Roll call and section Student order.
 */
export function resolveConflictDetails(
  diff: MatrixEditDiff,
  conflicts: readonly { rollCallId: number; studentId: number }[],
): MatrixConflictDetails {
  const conflictKeys = new Set(conflicts.map(cellCoordKey));
  if (conflictKeys.size === 0) {
    return { conflictKeys, items: [] };
  }

  const items: MatrixConflictCell[] = [];
  for (const rc of diff.rollCalls) {
    for (const change of rc.changes) {
      if (!conflictKeys.has(cellCoordKey({ rollCallId: rc.rollCallId, studentId: change.studentId }))) {
        continue;
      }
      items.push({
        rollCallId: rc.rollCallId,
        studentId: change.studentId,
        studentName: change.studentName,
        rollCallTitle: rc.title,
        startedAt: rc.startedAt,
      });
    }
  }
  return { conflictKeys, items };
}

/** Builds the deterministic batch edit payload for the Server Action (`batchSetMarks`). */
export function buildBatchEditsPayload(
  matrix: ReportMatrix,
  overrides: MatrixCellOverrides,
): BatchEditPayloadItem[] {
  const items: BatchEditPayloadItem[] = [];
  for (const rc of matrix.rollCalls) {
    for (const [studentKey, rcMap] of Object.entries(overrides)) {
      const studentId = Number(studentKey);
      if (!Object.hasOwn(rcMap, rc.id)) continue;
      const coord = { studentId, rollCallId: rc.id };
      if (!isCellDirty(matrix, overrides, coord)) continue;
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

/**
 * Recalculates student rates, Group section averages, per-Roll-call footer rates, and the
 * overall Report average from the persisted matrix plus pending overrides using current Mark
 * weights (ADR 0010), preserving the exact pre-edit student row order.
 */
export function computeLivePreview(
  matrix: ReportMatrix,
  sections: readonly ReportSection[],
  overrides: MatrixCellOverrides,
): MatrixLivePreview {
  const weights = new Map(matrix.marks.map((m) => [m.id, m.weight]));
  const rollCallTotals = new Map<number, { sum: number; counted: number }>();
  for (const rc of matrix.rollCalls) {
    rollCallTotals.set(rc.id, { sum: 0, counted: 0 });
  }

  const allStudentRates: (Rate | null)[] = [];
  const nextSections: ReportSection[] = sections.map((section) => {
    const nextStudents: ReportRow[] = section.students.map((student) => {
      let studentSum = 0;
      let studentCounted = 0;

      for (const rc of matrix.rollCalls) {
        const markId = effectiveCellMark(matrix, overrides, {
          studentId: student.studentId,
          rollCallId: rc.id,
        });
        if (markId === undefined || markId === null) continue;
        const weight = weights.get(markId);
        if (weight === null || weight === undefined) continue;

        studentSum += weight;
        studentCounted += 1;
        const rcTotal = rollCallTotals.get(rc.id);
        if (rcTotal) {
          rcTotal.sum += weight;
          rcTotal.counted += 1;
        }
      }

      const rate = rateOf(studentSum, studentCounted);
      allStudentRates.push(rate);
      return { ...student, rate };
    });

    return {
      ...section,
      students: nextStudents,
      average: averageRates(nextStudents.map((s) => s.rate)),
    };
  });

  const rollCallRates: Record<number, number | null> = {};
  for (const rc of matrix.rollCalls) {
    const total = rollCallTotals.get(rc.id);
    rollCallRates[rc.id] = total ? (rateOf(total.sum, total.counted)?.percent ?? null) : null;
  }

  return {
    sections: nextSections,
    rollCallRates,
    overallAverage: averageRates(allStudentRates),
  };
}
