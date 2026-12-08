// Pure, client-safe batch editing session model for the Attendance Report matrix (Spec #237, #238).
import type { WeightedMark } from "./lists";
import { rateOf, type Rate } from "./rate";
import type { ReportRow, ReportSection } from "./report";
import type { ReportMatrix } from "./report-matrix";

export type MatrixCellCoord = {
  studentId: number;
  rollCallId: number;
};

/** Local unpersisted overrides keyed by `studentId -> rollCallId -> markId | null`. */
export type MatrixCellOverrides = Record<number, Record<number, number | null>>;

export type MatrixEditSession = {
  isEditing: boolean;
  selectedCell: MatrixCellCoord | null;
  overrides: MatrixCellOverrides;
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

/** First character of a mark's configured `code` (lowercased), used for keyboard shortcut display & matching. */
export function shortcutKeyForMark(mark: { code: string }): string {
  return [...mark.code.trim().toLocaleLowerCase()][0] ?? "";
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

  const original = matrix.cells[coord.studentId][coord.rollCallId];
  const current = effectiveCellMark(matrix, session.overrides, coord);
  if (current === markId) return session;

  const nextOverrides: MatrixCellOverrides = { ...session.overrides };
  const prevStudent = nextOverrides[coord.studentId];

  if (markId === original) {
    if (!prevStudent || !Object.hasOwn(prevStudent, coord.rollCallId)) return session;
    const rest = { ...prevStudent };
    delete rest[coord.rollCallId];
    if (Object.keys(rest).length === 0) {
      delete nextOverrides[coord.studentId];
    } else {
      nextOverrides[coord.studentId] = rest;
    }
  } else {
    nextOverrides[coord.studentId] = {
      ...prevStudent,
      [coord.rollCallId]: markId,
    };
  }

  return {
    ...session,
    overrides: nextOverrides,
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

/** Returns a clean read-only session with all pending overrides discarded. */
export function discardEditSession(): MatrixEditSession {
  return {
    isEditing: false,
    selectedCell: null,
    overrides: {},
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

function averageRates(rates: readonly (Rate | null)[]): number | null {
  let sum = 0;
  let counted = 0;
  for (const rate of rates) {
    if (rate === null) continue;
    sum += rate.percent;
    counted += 1;
  }
  return counted === 0 ? null : sum / counted;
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
