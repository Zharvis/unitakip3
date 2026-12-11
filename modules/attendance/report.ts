// Attendance reporting (docs/CONTEXT.md, "Attendance rate", "Mark weight", "Rate band"; ADR 0010):
// both the facility Report and one student's attendance history live behind this one seam, so
// period bounds, saved-Roll-call filtering and Mark weights can never drift between them.
//
//   import * as report from "@/modules/attendance/report";
//   const data = await report.read(supabase, i18n, searchParams);
//   const student = await report.ofStudent(supabase, i18n, studentId, searchParams);
//
// Takes the caller's Supabase client and does no role checks of its own: RLS lets only staff read
// `attendance_settings`, and every read here returns an empty Report or null without them. That
// is the staff check: Roll call takers (ADR 0008) can read some `roll_call_students` rows.
import "server-only";
import { check, idArg, parseId, parsePublicId } from "@/lib/action";
import { cyclesNewestFirst, type Cycle } from "@/lib/cycles";
import * as cycles from "@/lib/cycles-server";
import { groupFilter } from "@/lib/group-kind";
import { getGroups } from "@/lib/groups";
import type { I18n } from "@/lib/i18n/core";
import { firstParam } from "@/lib/search-params";
import type { Supabase } from "@/lib/supabase";
import { localDayKey } from "@/lib/time";
import * as lists from "./lists";
import type { MarkKey, RollCallTitle, WeightedMark } from "./lists";
import { attendanceRates, type Levels, type Rate, type RateCell } from "./rate";
import { buildReport, type RawMatrixRollCall, type Report, type ReportGroup, type ReportInput, type ReportStudent } from "./report-model";
import { defaultPeriod, periodBounds, resolvePeriod, type Period, type ReportSort } from "./report-period";
import { blockKey, blocks, parseStatus, type BlockSnapshot, type Status } from "./roll-calls";

const DEFAULT_LEVELS: Levels = { lower: 75, upper: 90 };
const PAGE_SIZE = 1000;
const STUDENT_CHUNK = 200;

type ParamValue = string | string[] | undefined;
type IdParam = number | string | string[] | null | undefined;

export type ReportQuery = {
  from?: ParamValue;
  to?: ParamValue;
  title?: IdParam;
  group?: ParamValue;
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

export type ReportData = Report & {
  filters: { period: Period; titleId: number | null; groupId: number | null; groupPublicId: string | null; sort: ReportSort };
  /** Facility Cycles, newest first by `firstDay`. */
  cycles: Cycle[];
  titles: RollCallTitle[];
  groups: (ReportGroup & { publicId: string })[];
  levels: Levels;
};

/** The student a per-student attendance page is about. */
export type StudentRef = {
  id: number;
  publicId: string;
  firstName: string;
  lastName: string;
  name: string;
  isActive: boolean;
};

/** One Roll call the student was in, as their row in it reads. No `mark` is unmarked. */
export type StudentRollCall = {
  rollCallId: number;
  rollCallPublicId: string;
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

/** `ids` in slices short enough for one `in` filter. */
function chunked(ids: readonly number[]): (readonly number[])[] {
  const chunks: (readonly number[])[] = [];
  for (let i = 0; i < ids.length; i += STUDENT_CHUNK) chunks.push(ids.slice(i, i + STUDENT_CHUNK));
  return chunks;
}

/**
 * Paginates a PostgREST query (past its 1000-row cap) until a page comes back shorter than
 * `PAGE_SIZE`. The query must be in a stable order.
 */
export async function readAllPages<T>(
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
 * for `studentIds` (every student when left out). Roll calls come oldest first and only when one
 * of the students is in them.
 * Used by `read`, `ofStudent` and `forStudentPanel`; the rate module trusts it.
 */
export async function savedCells(
  supabase: Supabase,
  { period, titleId = null, studentIds }: { period: Period; titleId?: number | null; studentIds?: readonly number[] },
): Promise<SavedCells> {
  const { from, until } = periodBounds(period);
  const chunks = studentIds ? chunked(studentIds) : [null];

  const pages = await Promise.all(
    chunks.map((ids) =>
      readAllPages<{
        student_id: number;
        mark_id: number | null;
        roll_call: { id: number; public_id: string; started_at: string; title: { name: string } | null };
      }>((start, end) => {
        let q = supabase
          .from("roll_call_students")
          .select("student_id, mark_id, roll_call:roll_calls!inner(id, public_id, started_at, title:roll_call_titles(name))")
          .eq("roll_call.status", "saved")
          .gte("roll_call.started_at", from.toISOString())
          .lt("roll_call.started_at", until.toISOString())
          .order("id", { ascending: true })
          .range(start, end);
        if (ids) q = q.in("student_id", ids);
        if (titleId !== null) q = q.eq("roll_call.title_id", idArg(titleId));
        return q;
      }),
    ),
  );

  const rollCalls = new Map<number, RawMatrixRollCall>();
  const cells: RateCell[] = [];
  for (const row of pages.flat()) {
    const rc = row.roll_call;
    if (!rollCalls.has(rc.id)) rollCalls.set(rc.id, { id: rc.id, publicId: rc.public_id, startedAt: rc.started_at, title: rc.title?.name ?? null });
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

/** The ids of a Group's or Club's Members now. */
async function memberIds(supabase: Supabase, groupId: number): Promise<number[]> {
  const { data } = check(await supabase.from("group_members").select("student_id").eq("group_id", idArg(groupId)));
  return data.map((m) => m.student_id);
}

/** The students among `ids` RLS lets the caller read, with every Group and Club membership they have now. */
async function studentsWithMemberships(
  supabase: Supabase,
  t: I18n["t"],
  ids: readonly number[],
): Promise<{ students: ReportStudent[]; memberships: { studentId: number; groupId: number }[] }> {
  const pages = await Promise.all(
    chunked(ids).map((chunk) =>
      supabase
        .from("students")
        .select("id, public_id, first_name, last_name, is_active, memberships:group_members(group_id)")
        .in("id", chunk)
        .then(check),
    ),
  );
  const rows = pages.flatMap((p) => p.data);
  return {
    students: rows.map((r) => ({
      studentId: r.id,
      publicId: r.public_id,
      firstName: r.first_name,
      lastName: r.last_name,
      name: t("common.fullName", { first: r.first_name, last: r.last_name }),
      isActive: r.is_active,
    })),
    memberships: rows.flatMap((r) => r.memberships.map((m) => ({ studentId: r.id, groupId: m.group_id }))),
  };
}

/**
 * Reads the Attendance Report for the given URL/filter params: resolves and clamps period, Roll
 * call title, Group/Club filter and sort against live data, loads the saved Roll calls and their
 * cells once (`savedCells`) with the names and memberships of the students in them, and builds
 * the Report from that one load (`buildReport`). Returns an empty Report to anyone but staff.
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
  const build = (input: Omit<ReportInput, "sort" | "compare">) => buildReport({ ...input, sort, compare: f.compare });

  // The staff check: only staff can read Attendance settings. Roll call takers can read the
  // `roll_call_students` rows of Roll calls they took (ADR 0008), so loading on regardless would
  // show them a Report of those.
  if (!levels) {
    return {
      filters: { period, titleId: null, groupId: null, groupPublicId: null, sort },
      cycles: [],
      titles: [],
      groups: [],
      levels: DEFAULT_LEVELS,
      ...build({ rollCalls: [], cells: [], students: [], memberships: [], groups: [], marks: [], groupFilter: null }),
    };
  }

  const titleId = resolveTitleId(query.title, titles);
  const selectedGroup = groupFilter(query.group, groups);
  const groupId = selectedGroup?.id ?? null;
  const groupPublicId = selectedGroup?.publicId ?? null;
  // A Group or Club filter matches any membership now, and narrows the cell query to its Members.
  const studentIds = groupId === null ? undefined : await memberIds(supabase, groupId);
  const saved = await savedCells(supabase, { period, titleId, studentIds });
  const { students, memberships } = await studentsWithMemberships(supabase, t, [...new Set(saved.cells.map((c) => c.studentId))]);

  return {
    filters: { period, titleId, groupId, groupPublicId, sort },
    cycles: cyclesNewestFirst(allCycles),
    titles,
    groups,
    levels,
    ...build({ ...saved, students, memberships, groups, marks, groupFilter: groupId }),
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
  i18n: I18n,
  studentId: number,
  query: StudentReportQuery = {},
  options: ReadOptions = {},
): Promise<StudentAttendance | null> {
  return readStudentAttendance(supabase, i18n, { column: "id", value: idArg(studentId) }, query, options);
}

/**
 * Resolves a Student by its URL `public_id` and reads their Roll calls for the period/title;
 * returns null for malformed IDs, missing students, or when RLS hides Attendance settings.
 */
export async function ofStudentByPublicId(
  supabase: Supabase,
  i18n: I18n,
  publicId: string,
  query: StudentReportQuery = {},
  options: ReadOptions = {},
): Promise<StudentAttendance | null> {
  const parsed = parsePublicId(publicId);
  if (parsed === null) return null;
  return readStudentAttendance(supabase, i18n, { column: "public_id", value: parsed }, query, options);
}

async function readStudentAttendance(
  supabase: Supabase,
  { t }: I18n,
  lookup: { column: "id"; value: number } | { column: "public_id"; value: string },
  query: StudentReportQuery = {},
  { now = new Date() }: ReadOptions = {},
): Promise<StudentAttendance | null> {
  const studentQuery =
    lookup.column === "id"
      ? supabase.from("students").select("id, public_id, first_name, last_name, is_active").eq("id", lookup.value)
      : supabase
          .from("students")
          .select("id, public_id, first_name, last_name, is_active")
          .eq("public_id", lookup.value);
  const [levels, titles, marks, allCycles, { data: student }] = await Promise.all([
    lists.rateLevels(supabase),
    lists.titles(supabase),
    lists.weightedMarks(supabase),
    cycles.list(supabase),
    studentQuery.maybeSingle().then(check),
  ]);
  if (!levels || !student) return null;
  const id = student.id;

  const period = resolvePeriod(query, now, allCycles);

  const titleId = resolveTitleId(query.title, titles);
  const { from, until } = periodBounds(period);
  let rcQuery = supabase
    .from("roll_call_students")
    .select(
      `note,
       mark:roll_call_marks(id, key, name, code, color),
       roll_call:roll_calls!inner(id, public_id, status, started_at, title:roll_call_titles(name))`,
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
        rollCallPublicId: r.roll_call.public_id,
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
      publicId: student.public_id,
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
        `id, public_id, status, started_at, title:roll_call_titles(name),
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
        rollCallPublicId: rc.public_id,
        title: rc.title?.name ?? null,
        status: parseStatus(rc.status),
        startedAt: rc.started_at,
        mark: row?.mark ? { ...row.mark, key: row.mark.key as MarkKey | null } : null,
        note: row?.note ?? null,
      };
    }),
  };
}
