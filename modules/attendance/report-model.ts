// The Report model: pure and client-safe. From one load of saved Roll calls and their cells it builds
// everything the Attendance Report shows: rows (counts, unmarked, Attendance rate), Group sections
// with averages, the visible mark columns, the spreadsheet matrix (Roll calls oldest -> newest,
// grouped by facility-local day) and the per-Roll-call and overall rates. Every rate comes from one
// call to the Attendance rate module (rate.ts, ADR 0010). `report.read` loads; this builds.
import type { GroupKind } from "@/lib/group-kind";
import { groupSections } from "@/lib/group-sections";
import { localDayKey } from "@/lib/time";
import type { WeightedMark } from "./lists";
import { attendanceRates, type Rate, type RateCell } from "./rate";
import type { ReportSort } from "./report-period";

export type ReportGroup = { id: number; name: string; color: string | null; kind: GroupKind };

/** A student as the Report names them. */
export type ReportStudent = {
  studentId: number;
  publicId: string;
  firstName: string;
  lastName: string;
  name: string;
  isActive: boolean;
};

/** One student's row in the Report. `counts` maps a mark id to how often they got it. */
export type ReportRow = ReportStudent & {
  /** The student's current Group (Clubs don't count); null for none. */
  groupId: number | null;
  rollCalls: number;
  unmarked: number;
  counts: Record<number, number>;
  /** Attendance rate over saved Roll calls with current Mark weights (ADR 0010), or null. */
  rate: Rate | null;
};

/** One Group section of the Report (`group` is null for students with no Group). */
export type ReportSection = {
  group: ReportGroup | null;
  students: ReportRow[];
  /** Equal-weight mean of the section's students' Attendance rates (unrounded), or null. */
  average: number | null;
};

/** One saved Roll call column in chronological order (oldest -> newest). */
export type MatrixRollCall = {
  id: number;
  publicId: string;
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

/** A saved Roll call as loaded, before it becomes a matrix column. */
export type RawMatrixRollCall = {
  id: number;
  publicId: string;
  startedAt: string;
  title: string | null;
};

export type ReportInput = {
  /** Saved Roll calls in the period, oldest first. */
  rollCalls: readonly RawMatrixRollCall[];
  /** Their cells; may hold students the Group filter leaves out. */
  cells: readonly RateCell[];
  /** The students in `cells`; a cell whose student is missing here isn't shown. */
  students: readonly ReportStudent[];
  /** Every Group and Club membership of those students, as it is now. */
  memberships: readonly { studentId: number; groupId: number }[];
  /** Every Group and Club; only Groups make sections. */
  groups: readonly ReportGroup[];
  /** Every mark, retired ones included, in list order, with its current weight. */
  marks: readonly WeightedMark[];
  /** Show only Members of this Group or Club (any membership), or everyone with null. */
  groupFilter: number | null;
  sort: ReportSort;
  compare: (a: string, b: string) => number;
};

export type Report = {
  /** Every shown student, in section order. */
  rows: ReportRow[];
  sections: ReportSection[];
  /** Whether any section belongs to a Group (so Group headings should be shown). */
  headed: boolean;
  /** Active marks in list order, plus retired marks given to a shown student. */
  columns: WeightedMark[];
  /** Equal-weight mean of all shown students' Attendance rates (unrounded), or null. */
  overallAverage: number | null;
  /** Saved Roll calls with at least one shown student (oldest -> newest) × shown students. */
  matrix: ReportMatrix;
  /** Each matrix Roll call's rate, pooled over the shown students' counted marks (unrounded), or null. */
  rollCallRates: Record<number, number | null>;
};

const EMPTY_MATRIX: ReportMatrix = { rollCalls: [], days: [], marks: [], cells: {} };

function byRate(compare: (a: string, b: string) => number) {
  return (a: ReportRow, b: ReportRow): number => {
    const missing = (a.rate === null ? 1 : 0) - (b.rate === null ? 1 : 0);
    if (missing !== 0) return missing;
    const diff = a.rate && b.rate ? a.rate.percent - b.rate.percent : 0;
    return diff !== 0 ? diff : compare(a.name, b.name);
  };
}

/** Columns grouped by facility-local day, keeping only Roll calls with a shown student. */
function matrixOf(
  rollCalls: readonly RawMatrixRollCall[],
  cells: readonly RateCell[],
  columns: WeightedMark[],
): ReportMatrix {
  const byStudent: MatrixCells = {};
  for (const { studentId, rollCallId, markId } of cells) (byStudent[studentId] ??= {})[rollCallId] = markId;
  const shown = new Set(cells.map((c) => c.rollCallId));

  const days: MatrixDayGroup[] = [];
  const columnsOfRollCalls: MatrixRollCall[] = [];
  for (const rc of rollCalls) {
    if (!shown.has(rc.id)) continue;
    const column = { id: rc.id, publicId: rc.publicId, day: localDayKey(rc.startedAt), startedAt: rc.startedAt, title: rc.title };
    columnsOfRollCalls.push(column);
    const last = days.at(-1);
    if (last?.day === column.day) last.rollCalls.push(column);
    else days.push({ day: column.day, rollCalls: [column] });
  }
  if (columnsOfRollCalls.length === 0) return EMPTY_MATRIX;
  return { rollCalls: columnsOfRollCalls, days, marks: columns, cells: byStudent };
}

/**
 * Every rate the Report shows, from one call to the Attendance rate module: each student's rate
 * and each Group section's average (sections and students kept in the given order), each Roll
 * call column's rate and the overall average. The loaded Report and the Edit-mode preview both
 * rate through here.
 */
export function rateReport<R extends { studentId: number }>({
  cells,
  marks,
  sections,
  rollCalls,
}: {
  cells: readonly RateCell[];
  marks: readonly WeightedMark[];
  sections: readonly { group: ReportGroup | null; students: readonly R[] }[];
  /** The matrix's Roll call columns, for `rollCallRates`. */
  rollCalls: readonly { id: number }[];
}): {
  sections: { group: ReportGroup | null; students: (R & { rate: Rate | null })[]; average: number | null }[];
  rollCallRates: Record<number, number | null>;
  overallAverage: number | null;
} {
  const rates = attendanceRates({ cells, marks, sections: sections.map((s) => s.students.map((r) => r.studentId)) });
  return {
    sections: sections.map((s, i) => ({
      group: s.group,
      students: s.students.map((r) => ({ ...r, rate: rates.byStudent.get(r.studentId) ?? null })),
      average: rates.bySection[i],
    })),
    rollCallRates: Object.fromEntries(rollCalls.map((rc) => [rc.id, rates.byRollCall.get(rc.id) ?? null])),
    overallAverage: rates.overall,
  };
}

/** Builds the whole Attendance Report from one load. */
export function buildReport({
  rollCalls,
  cells,
  students,
  memberships,
  groups,
  marks,
  groupFilter,
  sort,
  compare,
}: ReportInput): Report {
  const kindOf = new Map(groups.map((g) => [g.id, g.kind]));
  const groupOf = new Map<number, number>();
  const inFilter = new Set<number>();
  for (const { studentId, groupId } of memberships) {
    if (kindOf.get(groupId) === "group") groupOf.set(studentId, groupId);
    if (groupId === groupFilter) inFilter.add(studentId);
  }
  const named = new Map(students.map((s) => [s.studentId, s]));
  const shownCells = cells.filter((c) => named.has(c.studentId) && (groupFilter === null || inFilter.has(c.studentId)));

  const tallies = new Map<number, { rollCalls: number; unmarked: number; counts: Record<number, number> }>();
  const given = new Set<number>();
  for (const { studentId, markId } of shownCells) {
    let tally = tallies.get(studentId);
    if (!tally) tallies.set(studentId, (tally = { rollCalls: 0, unmarked: 0, counts: {} }));
    tally.rollCalls += 1;
    if (markId === null) {
      tally.unmarked += 1;
    } else {
      tally.counts[markId] = (tally.counts[markId] ?? 0) + 1;
      given.add(markId);
    }
  }

  const unrated = [...tallies].map(([studentId, tally]) => ({
    ...named.get(studentId)!,
    groupId: groupOf.get(studentId) ?? null,
    ...tally,
  }));
  const grouped = groupSections(
    unrated,
    groups.filter((g) => g.kind === "group"),
    compare,
  );
  const columns = marks.filter((m) => m.retiredAt === null || given.has(m.id));
  const matrix = matrixOf(rollCalls, shownCells, columns);
  const rated = rateReport({ cells: shownCells, marks, sections: grouped, rollCalls: matrix.rollCalls });

  const sections: ReportSection[] = rated.sections.map((s) =>
    sort === "rate" ? { ...s, students: s.students.toSorted(byRate(compare)) } : s,
  );

  return {
    rows: sections.flatMap((s) => s.students),
    sections,
    headed: sections.some((s) => s.group !== null),
    columns,
    overallAverage: rated.overallAverage,
    matrix,
    rollCallRates: rated.rollCallRates,
  };
}
