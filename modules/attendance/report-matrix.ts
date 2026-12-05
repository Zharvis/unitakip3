// Pure, client-safe spreadsheet matrix model for the Attendance Report: arranges saved Roll calls
// chronologically (oldest -> newest), groups them by facility-local day, maps each student's cell
// per Roll call, and computes each Roll call column's weighted attendance rate (ADR 0010).
import { localDayKey } from "@/lib/time";
import type { WeightedMark } from "./lists";

/** One saved Roll call column in chronological order (oldest -> newest). */
export type MatrixRollCall = {
  id: number;
  /** Facility-local day key ("YYYY-MM-DD", Europe/Berlin). */
  day: string;
  startedAt: string;
  title: string | null;
  /** Weighted attendance rate (0–100, unrounded) across the shown students in this Roll call, or null. */
  rate: number | null;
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
 * another Group's Roll call when a Group filter is active), computes each Roll call column's
 * weighted rate with current Mark weights (ADR 0010), and groups columns by facility-local day.
 */
export function buildReportMatrix(
  rawRollCalls: readonly RawMatrixRollCall[],
  rawEntries: readonly RawMatrixEntry[],
  allMarks: readonly WeightedMark[],
  shownStudentIds?: ReadonlySet<number>,
): ReportMatrix {
  if (rawRollCalls.length === 0 || rawEntries.length === 0) return EMPTY_MATRIX;

  const weights = new Map(allMarks.map((m) => [m.id, m.weight]));
  const cells: MatrixCells = {};
  const rollCallStats = new Map<number, { participants: number; sum: number; counted: number }>();
  const usedMarks = new Set<number>();

  for (const entry of rawEntries) {
    if (shownStudentIds && !shownStudentIds.has(entry.studentId)) continue;
    let studentCells = cells[entry.studentId];
    if (!studentCells) {
      studentCells = {};
      cells[entry.studentId] = studentCells;
    }
    studentCells[entry.rollCallId] = entry.markId;

    let stats = rollCallStats.get(entry.rollCallId);
    if (!stats) {
      stats = { participants: 0, sum: 0, counted: 0 };
      rollCallStats.set(entry.rollCallId, stats);
    }
    stats.participants += 1;

    if (entry.markId !== null) {
      usedMarks.add(entry.markId);
      const weight = weights.get(entry.markId);
      if (weight !== null && weight !== undefined) {
        stats.sum += weight;
        stats.counted += 1;
      }
    }
  }

  const rollCalls: MatrixRollCall[] = [];
  for (const rc of rawRollCalls) {
    const stats = rollCallStats.get(rc.id);
    if (!stats || stats.participants === 0) continue;
    rollCalls.push({
      id: rc.id,
      day: localDayKey(rc.startedAt),
      startedAt: rc.startedAt,
      title: rc.title,
      rate: stats.counted === 0 ? null : stats.sum / stats.counted,
    });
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
