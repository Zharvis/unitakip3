// Attendance reporting (docs/CONTEXT.md, "Attendance rate", "Mark weight", "Rate band"; ADR 0010):
// both the facility Report and one student's attendance history live behind this one seam, so
// period bounds, saved-Roll-call filtering and Mark weights can never drift between them.
//
//   import * as report from "@/modules/attendance/report";
//   const data = await report.read(supabase, i18n, searchParams);
//   const student = await report.ofStudent(supabase, i18n, studentId, searchParams);
//
// Takes the caller's Supabase client and does no role checks: RLS lets staff read `attendance_settings`,
// `attendance_report` and `roll_call_students`; non-staff callers (including Roll call takers,
// ADR 0008) get an empty Report or null.
import "server-only";
import { check, idArg, parseId } from "@/lib/action";
import { cyclesNewestFirst, type Cycle } from "@/lib/cycles";
import * as cycles from "@/lib/cycles-server";
import { groupFilter, type GroupKind } from "@/lib/group-kind";
import { getGroups } from "@/lib/groups";
import { groupSections } from "@/lib/group-sections";
import type { I18n } from "@/lib/i18n/core";
import { firstParam } from "@/lib/search-params";
import type { Supabase } from "@/lib/supabase";
import { localDayKey } from "@/lib/time";
import * as lists from "./lists";
import type { MarkKey, RollCallTitle, WeightedMark } from "./lists";
import { attendanceRates, type Levels, type Rate, type RateCell } from "./rate";
import { buildReportMatrix, EMPTY_MATRIX, type RawMatrixRollCall, type ReportMatrix } from "./report-matrix";
import { defaultPeriod, periodBounds, resolvePeriod, type Period, type ReportSort } from "./report-period";
import { blockKey, blocks, countsByMark, parseStatus, type BlockSnapshot, type Status } from "./roll-calls";

const DEFAULT_LEVELS: Levels = { lower: 75, upper: 90 };
const PAGE_SIZE = 1000;
const STUDENT_CHUNK = 200;

type ParamValue = string | string[] | undefined;
type IdParam = number | string | string[] | null | undefined;

export type ReportGroup = { id: number; name: string; color: string | null; kind: GroupKind };

/** One student's row in the Report. `counts` maps a mark id to how often they got it. */
export type ReportRow = {
  studentId: number;
  firstName: string;
  lastName: string;
  name: string;
  isActive: boolean;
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

export type ReportQuery = {
  from?: ParamValue;
  to?: ParamValue;
  title?: IdParam;
  group?: IdParam;
  sort?: ParamValue;
};

export type StudentReportQuery = {
  from?: ParamValue;
  to?: ParamValue;
  title?: IdParam;
};

export type ReadOptions = {
  /** Clock used when `from` or `to` is missing (defaults to now). */
  now?: Date;
};

export type ReportData = {
  filters: { period: Period; titleId: number | null; groupId: number | null; sort: ReportSort };
  /** Facility Cycles, newest first by `firstDay`. */
  cycles: Cycle[];
  titles: RollCallTitle[];
  groups: ReportGroup[];
  levels: Levels;
  /** Active marks in list order, plus retired marks that appear in at least one row. */
  columns: WeightedMark[];
  rows: ReportRow[];
  sections: ReportSection[];
  /** Whether any section belongs to a Group (so Group headings should be shown). */
  headed: boolean;
  /** Equal-weight mean of all shown students' Attendance rates (unrounded), or null. */
  overallAverage: number | null;
  /** Spreadsheet matrix of saved Roll calls (oldest -> newest) × shown students. */
  matrix: ReportMatrix;
  /** Each matrix Roll call's rate, pooled over the shown students' counted marks (unrounded), or null. */
  rollCallRates: Record<number, number | null>;
};

/** The student a per-student attendance page is about. */
export type StudentRef = { id: number; firstName: string; lastName: string; name: string; isActive: boolean };

/** One Roll call the student was in, as their row in it reads. No `mark` is unmarked. */
export type StudentRollCall = {
  rollCallId: number;
  title: string | null;
  status: Status;
  startedAt: string;
  mark: { id: number; key: MarkKey | null; name: string; code: string; color: string } | null;
  note: string | null;
  block: BlockSnapshot | null;
};

export type StudentAttendance = {
  student: StudentRef;
  filters: { period: Period; titleId: number | null };
  /** Facility Cycles, newest first by `firstDay`. */
  cycles: Cycle[];
  titles: RollCallTitle[];
  levels: Levels;
  /** Attendance rate over the saved Roll calls in this period and title (ADR 0010), or null. */
  rate: Rate | null;
  rollCalls: StudentRollCall[];
};

// ── Internal period, filter & rate calculations ──────────────

function asSearchParam(value: IdParam): ParamValue {
  if (value === null || value === undefined) return undefined;
  return typeof value === "number" ? String(value) : value;
}

function resolveTitleId(value: IdParam, titles: readonly { id: number }[]): number | null {
  const wanted = parseId(firstParam(asSearchParam(value)));
  return titles.some((t) => t.id === wanted) ? wanted : null;
}

function resolveSort(value: ParamValue): ReportSort {
  return firstParam(value) === "rate" ? "rate" : "name";
}

function byRate(compare: (a: string, b: string) => number) {
  return (a: { name: string; rate: Rate | null }, b: { name: string; rate: Rate | null }): number => {
    const missing = (a.rate === null ? 1 : 0) - (b.rate === null ? 1 : 0);
    if (missing !== 0) return missing;
    const diff = a.rate && b.rate ? a.rate.percent - b.rate.percent : 0;
    return diff !== 0 ? diff : compare(a.name, b.name);
  };
}

function visibleColumns(marks: readonly WeightedMark[], rows: readonly { counts: Record<number, number> }[]): WeightedMark[] {
  const counted = new Set(
    rows.flatMap((r) =>
      Object.entries(r.counts)
        .filter(([, n]) => n > 0)
        .map(([id]) => Number(id)),
    ),
  );
  return marks.filter((m) => m.retiredAt === null || counted.has(m.id));
}

/** Paginates a PostgREST query until a page comes back shorter than `PAGE_SIZE`. */
async function readAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string; details?: string | null } | null }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data } = check(await fetchPage(offset, offset + PAGE_SIZE - 1));
    all.push(...data);
    if (data.length < PAGE_SIZE) return all;
  }
}

// ── Public reads ─────────────────────────────────────────────

/** The saved Roll calls (oldest first) and the cells of the students in them. */
export type SavedCells = { rollCalls: RawMatrixRollCall[]; cells: RateCell[] };

/**
 * The one definition of what counts toward an Attendance rate (ADR 0010): every cell of a saved
 * Roll call started in `period` (facility days, via `periodBounds`), optionally under `titleId`,
 * for `studentIds`. Roll calls come oldest first and only when one of the students is in them.
 * Used by `read`, `ofStudent` and `forStudentPanel`; the rate module trusts it.
 */
export async function savedCells(
  supabase: Supabase,
  { period, titleId = null, studentIds }: { period: Period; titleId?: number | null; studentIds: readonly number[] },
): Promise<SavedCells> {
  const { from, until } = periodBounds(period);
  const chunks: (readonly number[])[] = [];
  for (let i = 0; i < studentIds.length; i += STUDENT_CHUNK) chunks.push(studentIds.slice(i, i + STUDENT_CHUNK));

  const pages = await Promise.all(
    chunks.map((ids) =>
      readAllPages<{
        student_id: number;
        mark_id: number | null;
        roll_call: { id: number; started_at: string; title: { name: string } | null };
      }>((start, end) => {
        let q = supabase
          .from("roll_call_students")
          .select("student_id, mark_id, roll_call:roll_calls!inner(id, started_at, title:roll_call_titles(name))")
          .eq("roll_call.status", "saved")
          .gte("roll_call.started_at", from.toISOString())
          .lt("roll_call.started_at", until.toISOString())
          .in("student_id", ids)
          .order("id", { ascending: true })
          .range(start, end);
        if (titleId !== null) q = q.eq("roll_call.title_id", idArg(titleId));
        return q;
      }),
    ),
  );

  const rollCalls = new Map<number, RawMatrixRollCall>();
  const cells: RateCell[] = [];
  for (const row of pages.flat()) {
    const rc = row.roll_call;
    if (!rollCalls.has(rc.id)) rollCalls.set(rc.id, { id: rc.id, startedAt: rc.started_at, title: rc.title?.name ?? null });
    cells.push({ studentId: row.student_id, rollCallId: rc.id, markId: row.mark_id });
  }
  return {
    rollCalls: [...rollCalls.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id),
    cells,
  };
}

/** One student's Attendance rate over their saved cells (ADR 0010), or null with nothing counted. */
function rateOfStudent(studentId: number, cells: readonly RateCell[], marks: readonly WeightedMark[]): Rate | null {
  return attendanceRates({ cells, marks }).byStudent.get(studentId) ?? null;
}

/**
 * Reads the Attendance Report for the given URL/filter params, resolving and clamping period,
 * Roll call title, Group/Club filter and sort against live data, and computing each student's
 * Attendance rate (ADR 0010), visible mark columns, Group sections with per-section averages and
 * the overall average. Returns an empty Report for non-staff callers under RLS.
 */
export async function read(
  supabase: Supabase,
  { t, f }: I18n,
  query: ReportQuery = {},
  { now = new Date() }: ReadOptions = {},
): Promise<ReportData> {
  const sort = resolveSort(query.sort);
  const [levels, titles, marks, groups, allCycles] = await Promise.all([
    lists.rateLevels(supabase),
    lists.titles(supabase),
    lists.weightedMarks(supabase),
    getGroups(supabase),
    cycles.list(supabase),
  ]);
  const period = resolvePeriod(query, now, levels ? allCycles : []);
  if (!levels) {
    return {
      filters: { period, titleId: null, groupId: null, sort },
      cycles: [],
      titles: [],
      groups: [],
      levels: DEFAULT_LEVELS,
      columns: [],
      rows: [],
      sections: [],
      headed: false,
      overallAverage: null,
      matrix: EMPTY_MATRIX,
      rollCallRates: {},
    };
  }

  const titleId = resolveTitleId(query.title, titles);
  const groupId = groupFilter(asSearchParam(query.group), groups);
  const { from, until } = periodBounds(period);
  const { data } = check(
    await supabase.rpc("attendance_report", {
      p_from: from.toISOString(),
      p_until: until.toISOString(),
      ...(titleId === null ? {} : { p_title_id: idArg(titleId) }),
      ...(groupId === null ? {} : { p_group_id: idArg(groupId) }),
    }),
  );

  const studentIds = data.map((r) => r.student_id);
  const [groupByStudent, saved] = await Promise.all([
    (async () => {
      const map = new Map<number, number>();
      for (let i = 0; i < studentIds.length; i += STUDENT_CHUNK) {
        const { data: memberships } = check(
          await supabase
            .from("group_members")
            .select("student_id, group_id")
            .eq("group_kind", "group")
            .in("student_id", studentIds.slice(i, i + STUDENT_CHUNK)),
        );
        for (const m of memberships) map.set(m.student_id, m.group_id);
      }
      return map;
    })(),
    savedCells(supabase, { period, titleId, studentIds }),
  ]);

  const unrated = data.map((r) => ({
    studentId: r.student_id,
    firstName: r.first_name,
    lastName: r.last_name,
    name: t("common.fullName", { first: r.first_name, last: r.last_name }),
    isActive: r.is_active,
    groupId: groupByStudent.get(r.student_id) ?? null,
    rollCalls: r.roll_calls,
    unmarked: r.unmarked,
    counts: countsByMark(r.counts),
  }));
  const grouped = groupSections(
    unrated,
    groups.filter((g) => g.kind === "group"),
    f.compare,
  );
  const rates = attendanceRates({
    cells: saved.cells,
    marks,
    sections: grouped.map((s) => s.students.map((r) => r.studentId)),
  });
  const rated = (r: (typeof unrated)[number]): ReportRow => ({ ...r, rate: rates.byStudent.get(r.studentId) ?? null });

  const rows = unrated.map(rated);
  const sections: ReportSection[] = grouped.map((s, i) => {
    const students = s.students.map(rated);
    return {
      group: s.group,
      students: sort === "rate" ? students.toSorted(byRate(f.compare)) : students,
      average: rates.bySection[i],
    };
  });
  const matrix = buildReportMatrix(saved.rollCalls, saved.cells, marks);

  return {
    filters: { period, titleId, groupId, sort },
    cycles: cyclesNewestFirst(allCycles),
    titles,
    groups,
    levels,
    columns: visibleColumns(marks, rows),
    rows,
    sections,
    headed: sections.some((s) => s.group !== null),
    overallAverage: rates.overall,
    matrix,
    rollCallRates: Object.fromEntries(matrix.rollCalls.map((rc) => [rc.id, rates.byRollCall.get(rc.id) ?? null])),
  };
}

/**
 * Reads one student's Roll calls for the given period (defaulting to the Cycle covering `now` in
 * facility time, or the current facility-local month when none covers `now`, matching the Report)
 * and optional Roll call title, newest first, open Roll calls included, along with their Attendance
 * rate over the saved Roll calls using current Mark weights (ADR 0010). Returns null when the
 * student doesn't exist or RLS hides Attendance settings.
 */
export async function ofStudent(
  supabase: Supabase,
  { t }: I18n,
  studentId: number,
  query: StudentReportQuery = {},
  { now = new Date() }: ReadOptions = {},
): Promise<StudentAttendance | null> {
  const id = idArg(studentId);
  const [levels, titles, marks, allCycles, { data: student }] = await Promise.all([
    lists.rateLevels(supabase),
    lists.titles(supabase),
    lists.weightedMarks(supabase),
    cycles.list(supabase),
    supabase.from("students").select("id, first_name, last_name, is_active").eq("id", id).maybeSingle().then(check),
  ]);
  if (!levels || !student) return null;

  const period = resolvePeriod(query, now, allCycles);

  const titleId = resolveTitleId(query.title, titles);
  const { from, until } = periodBounds(period);
  let rcQuery = supabase
    .from("roll_call_students")
    .select(
      `note,
       mark:roll_call_marks(id, key, name, code, color),
       roll_call:roll_calls!inner(id, status, started_at, title:roll_call_titles(name))`,
    )
    .eq("student_id", id)
    .gte("roll_call.started_at", from.toISOString())
    .lt("roll_call.started_at", until.toISOString());
  if (titleId !== null) rcQuery = rcQuery.eq("roll_call.title_id", idArg(titleId));

  const [{ data: rows }, blocksByRow, saved] = await Promise.all([
    rcQuery.then(check),
    blocks(supabase, { studentId: id }),
    savedCells(supabase, { period, titleId, studentIds: [id] }),
  ]);

  const rollCalls = rows
    .map(
      (r): StudentRollCall => ({
        rollCallId: r.roll_call.id,
        title: r.roll_call.title?.name ?? null,
        status: parseStatus(r.roll_call.status),
        startedAt: r.roll_call.started_at,
        mark: r.mark && { ...r.mark, key: r.mark.key as MarkKey | null },
        note: r.note,
        block: blocksByRow.get(blockKey(r.roll_call.id, id)) ?? null,
      }),
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt) || b.rollCallId - a.rollCallId);

  return {
    student: {
      id: student.id,
      firstName: student.first_name,
      lastName: student.last_name,
      name: t("common.fullName", { first: student.first_name, last: student.last_name }),
      isActive: student.is_active,
    },
    filters: { period, titleId },
    cycles: cyclesNewestFirst(allCycles),
    titles,
    levels,
    rate: rateOfStudent(id, saved.cells, marks),
    rollCalls,
  };
}

/** How many of a Student's latest Roll calls Attendance's Student panel lists. */
const PANEL_LATEST = 5;

/** What Attendance's Student panel shows of one Student. */
export type StudentPanelData = {
  /**
   * The period `rate` is over: the Cycle covering `now` in facility time, or the current
   * facility-local month when none covers `now`, matching `ofStudent`'s default.
   */
  period: Period;
  levels: Levels;
  /** Attendance rate over the period's saved Roll calls (ADR 0010), or null when nothing counted. */
  rate: Rate | null;
  /** The latest Roll calls the Student was in, of any period, newest first, open ones included. */
  latest: Omit<StudentRollCall, "block">[];
};

/**
 * Reads what Attendance's Student panel shows of one Student: their Attendance rate for the Cycle
 * covering `now` in facility time (or the current facility-local month when none covers `now`,
 * matching `ofStudent`) and their latest Roll calls regardless of period. Inactive Students keep
 * theirs; a Student in no Roll call has an empty list and no rate. Returns null when RLS hides
 * Attendance settings.
 */
export async function forStudentPanel(
  supabase: Supabase,
  studentId: number,
  { now = new Date() }: ReadOptions = {},
): Promise<StudentPanelData | null> {
  const id = idArg(studentId);
  const [levels, marks, activeCycle, latest] = await Promise.all([
    lists.rateLevels(supabase),
    lists.weightedMarks(supabase),
    cycles.currentForDay(supabase, localDayKey(now)),
    supabase
      .from("roll_calls")
      .select(
        `id, status, started_at, title:roll_call_titles(name),
         rows:roll_call_students!inner(note, mark:roll_call_marks(id, key, name, code, color))`,
      )
      .eq("rows.student_id", id)
      .order("started_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PANEL_LATEST)
      .then(check),
  ]);
  if (!levels) return null;

  const period = defaultPeriod(now, activeCycle ? [activeCycle] : []);
  const saved = await savedCells(supabase, { period, studentIds: [id] });

  return {
    period,
    levels,
    rate: rateOfStudent(id, saved.cells, marks),
    latest: latest.data.map((rc) => {
      const row = rc.rows[0];
      return {
        rollCallId: rc.id,
        title: rc.title?.name ?? null,
        status: parseStatus(rc.status),
        startedAt: rc.started_at,
        mark: row?.mark ? { ...row.mark, key: row.mark.key as MarkKey | null } : null,
        note: row?.note ?? null,
      };
    }),
  };
}
