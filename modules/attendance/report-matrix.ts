// Pure, client-safe spreadsheet matrix model for the Attendance Report: arranges saved Roll calls
// chronologically (oldest -> newest), groups them by facility-local day, maps each student's cell
// per Roll call. Rates come from the Attendance rate module (rate.ts), not from here.
import { localDayKey } from "@/lib/time";
import type { WeightedMark } from "./lists";

/** One saved Roll call column in chronological order (oldest -> newest). */
export type MatrixRollCall = {
  id: number;
  /** Facility-local day key ("YYYY-MM-DD", Europe/Berlin). */
  day: string;
  startedAt: string;
  title: string | null;
};

/** Consecutive saved Roll calls taken on the same facility-local day. */
export type MatrixDayGroup = {
  day: string;
  rollCalls: MatrixRollCall[];
};

/**
 * Per-student cell map: `cells[studentId][rollCallId]` is:
 * - `number`: the Roll call mark id given to that student
 * - `null`: the student was in the Roll call, left unmarked
 * - absent key (`!(rollCallId in (cells[studentId] ?? {}))`): the student wasn't in the Roll call
 */
export type MatrixCells = Record<number, Record<number, number | null>>;

export type ReportMatrix = {
  rollCalls: MatrixRollCall[];
  days: MatrixDayGroup[];
  /** Active marks plus any retired mark that appears in the cells, in list order. */
  marks: WeightedMark[];
  cells: MatrixCells;
};

export const EMPTY_MATRIX: ReportMatrix = {
  rollCalls: [],
  days: [],
  marks: [],
  cells: {},
};

export type RawMatrixRollCall = {
  id: number;
  startedAt: string;
  title: string | null;
};

export type RawMatrixEntry = {
  rollCallId: number;
  studentId: number;
  markId: number | null;
};

/**
 * Builds the Report's spreadsheet matrix from saved Roll calls (already ordered oldest -> newest)
 * and their entries for the shown students. Drops Roll calls that have zero shown students (e.g.
 * another Group's Roll call when a Group filter is active) and groups columns by facility-local day.
 */
export function buildReportMatrix(
  rawRollCalls: readonly RawMatrixRollCall[],
  rawEntries: readonly RawMatrixEntry[],
  allMarks: readonly WeightedMark[],
  shownStudentIds?: ReadonlySet<number>,
): ReportMatrix {
  if (rawRollCalls.length === 0 || rawEntries.length === 0) return EMPTY_MATRIX;

  const cells: MatrixCells = {};
  const withStudents = new Set<number>();
  const usedMarks = new Set<number>();

  for (const entry of rawEntries) {
    if (shownStudentIds && !shownStudentIds.has(entry.studentId)) continue;
    let studentCells = cells[entry.studentId];
    if (!studentCells) {
      studentCells = {};
      cells[entry.studentId] = studentCells;
    }
    studentCells[entry.rollCallId] = entry.markId;
    withStudents.add(entry.rollCallId);
    if (entry.markId !== null) usedMarks.add(entry.markId);
  }

  const rollCalls: MatrixRollCall[] = [];
  for (const rc of rawRollCalls) {
    if (!withStudents.has(rc.id)) continue;
    rollCalls.push({ id: rc.id, day: localDayKey(rc.startedAt), startedAt: rc.startedAt, title: rc.title });
  }

  if (rollCalls.length === 0) return EMPTY_MATRIX;

  const days: MatrixDayGroup[] = [];
  for (const rc of rollCalls) {
    const prev = days[days.length - 1];
    if (prev && prev.day === rc.day) {
      prev.rollCalls.push(rc);
    } else {
      days.push({ day: rc.day, rollCalls: [rc] });
    }
  }

  const marks = allMarks.filter((m) => m.retiredAt === null || usedMarks.has(m.id));
  return { rollCalls, days, marks, cells };
}
