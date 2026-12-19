// The Uni plan module (see docs/CONTEXT.md): a Student's weekly university timetable, where it
// puts them (the Uni location) and whether it is paused (step 2 of the resolution rule).
//
//   import * as uniPlan from "@/modules/schedules/uni-plan";
//   const plan = await uniPlan.of(supabase, studentId); // null: no such Student, or not readable
//
// Every function takes the caller's Supabase client and does no role checks: RLS scopes the rows
// (staff read and edit every Uni plan, a Student account only reads its own). Commands check
// their input, so Server Actions only check the role, read the form and call one command.
// Confirming a Uni plan submission replaces the plan in SQL (modules/schedules/uni-plan-submission.ts).
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { check, idArg, throwFor, UserError } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import { getLocations, getSettings } from "@/modules/schedules/data";
import * as holiday from "@/modules/schedules/holiday";
import type { HolidayMode } from "@/modules/schedules/holiday-period";
import type { GroupKind } from "@/lib/group-kind";
import { isDayKey, localDayKey } from "@/lib/time";
import { SCHEDULE_FLAGS, type ScheduleFlag, type UniPlanSort } from "@/modules/schedules/uni-plans-url";
import {
  type PlanEntry,
  entryIdsArg,
  parsePlanEntries,
  parsePlanEntry,
  parsePlanEntryChange,
  planEntryFromRow,
} from "@/modules/schedules/plan-entry";

type Client = SupabaseClient<Database>;
type Location = Database["public"]["Tables"]["locations"]["Row"];
type SubmissionStatus = Database["public"]["Enums"]["uni_plan_submission_status"];

/** A Uni plan entry as read: a Plan entry with its row id. */
export type UniPlanEntry = PlanEntry & { id: number };

export type UniPlan = {
  /** By weekday, then start time; times as "HH:mm". */
  entries: UniPlanEntry[];
  /** The Uni system location: where the Student is during every entry. */
  location: Location;
  /**
   * Whether Holiday mode is in effect now, and why (the period, the manual switch, or both). While
   * it is, it pauses the plan, whatever `outsidePaused` says. A paused plan puts the Student nowhere.
   */
  holiday: HolidayMode;
  /** The Student's outside-paused switch, which pauses the plan too, whatever Holiday mode says. */
  outsidePaused: boolean;
  /** The Student's Travel time in whole minutes (1–180), null when not set. */
  travelMinutes: number | null;
};

/** Most entries one add may have: the plan editor adds one per ticked weekday. */
const MAX_ADD = 7;

/** The range of a Travel time, in whole minutes. */
export const TRAVEL_MINUTES = { min: 1, max: 180 } as const;

// ── Commands ─────────────────────────────────────────────────
// Ids and entries may come straight from a client (Server Action arguments): they are checked here.

/** Adds entries to the Student's Uni plan, at most one per weekday. */
export async function add(supabase: Client, studentId: number, entries: unknown): Promise<void> {
  const student_id = idArg(studentId);
  const rows = parsePlanEntries(entries, { max: MAX_ADD }).map((e) => ({ student_id, ...e }));
  const { error } = await supabase.from("student_schedule_entries").insert(rows);
  throwFor(error, { "23503": "errors.invalidSelection" });
}

/** Replaces one Uni plan entry. */
export async function update(supabase: Client, entryId: number, entry: unknown): Promise<void> {
  check(await supabase.from("student_schedule_entries").update(parsePlanEntry(entry)).eq("id", idArg(entryId)));
}

/**
 * Applies one change to several Uni plan entries (the same entry on other weekdays), each keeping
 * its weekday: one statement, so either every entry changes or none does.
 */
export async function updateEach(supabase: Client, entryIds: unknown, change: unknown): Promise<void> {
  const ids = entryIdsArg(entryIds, { max: MAX_ADD });
  check(await supabase.from("student_schedule_entries").update(parsePlanEntryChange(change)).in("id", ids));
}

/** Deletes Uni plan entries (one, or the same entry on other weekdays) in one statement. */
export async function remove(supabase: Client, entryIds: unknown): Promise<void> {
  check(await supabase.from("student_schedule_entries").delete().in("id", entryIdsArg(entryIds, { max: MAX_ADD })));
}

/** Deletes every entry of the Student's Uni plan. */
export async function clear(supabase: Client, studentId: number): Promise<void> {
  check(await supabase.from("student_schedule_entries").delete().eq("student_id", idArg(studentId)));
}

/** Pauses or resumes the Student's Uni plan with their outside-paused switch. */
export async function setOutsidePaused(supabase: Client, studentId: number, on: boolean): Promise<void> {
  check(await supabase.from("students").update({ outside_paused: on }).eq("id", idArg(studentId)));
}

/** Sets the Student's Travel time in whole minutes (1–180), or clears it with null. */
export async function setTravelTime(supabase: Client, studentId: number, minutes: unknown): Promise<void> {
  const travel_minutes = travelMinutesArg(minutes);
  check(await supabase.from("students").update({ travel_minutes }).eq("id", idArg(studentId)));
}

function travelMinutesArg(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value === "number" && Number.isInteger(value) && value >= TRAVEL_MINUTES.min && value <= TRAVEL_MINUTES.max) {
    return value;
  }
  throw new UserError("errors.invalidTravelTime", { ...TRAVEL_MINUTES });
}

// ── Queries ──────────────────────────────────────────────────

/** What `of` and `withStatus` read of a Student: the plan with what pauses it. */
const PLAN_COLUMNS = "is_active, outside_paused, travel_minutes, student_schedule_entries(id, weekday, start_time, end_time, title)";

/** The Student's row with `columns`, its Uni plan entries in weekday and time order. */
function readStudent<C extends string>(supabase: Client, studentId: number, columns: C) {
  return supabase
    .from("students")
    .select(columns)
    .eq("id", studentId)
    .order("weekday", { referencedTable: "student_schedule_entries" })
    .order("start_time", { referencedTable: "student_schedule_entries" });
}

/** The Uni plan of a Student row read with PLAN_COLUMNS, given Holiday mode now and the Locations. */
function planOf(
  student: {
    outside_paused: boolean;
    travel_minutes: number | null;
    student_schedule_entries: UniPlanEntry[];
  },
  holidayMode: HolidayMode,
  locations: readonly Location[],
): UniPlan {
  const location = locations.find((l) => l.role === "uni");
  if (!location) throw new Error("The Uni location is missing.");
  return {
    entries: student.student_schedule_entries.map(planEntryFromRow),
    location,
    holiday: holidayMode,
    outsidePaused: student.outside_paused,
    travelMinutes: student.travel_minutes,
  };
}

/** The Student's Uni plan, or null when there is no such Student or the caller can't read it. */
export async function of(supabase: Client, studentId: number): Promise<UniPlan | null> {
  const [{ data: student, error }, holidayMode, locations] = await Promise.all([
    readStudent(supabase, studentId, PLAN_COLUMNS).maybeSingle(),
    holiday.at(supabase),
    getLocations(supabase),
  ]);
  // Not check(): that would type a missing Student as present.
  throwFor(error, {});
  return student ? planOf(student, holidayMode, locations) : null;
}

/** A Student's latest Uni plan submission: pending, or how staff decided it. */
export type LatestSubmission = {
  id: number;
  status: SubmissionStatus;
  submitted_at: string;
  /** When staff confirmed or rejected it; null otherwise. */
  reviewed_at: string | null;
  reason: string | null;
};

export type UniPlanWithStatus = UniPlan & {
  /** "Uni plans expected from", as "YYYY-MM-DD"; null when not set. */
  expectedFrom: string | null;
  /** When the plan last changed (an ISO timestamp); null for never. */
  lastChanged: string | null;
  /** Whether the plan is out of date (the staff flag; docs/CONTEXT.md). */
  outOfDate: boolean;
  /** Their latest Uni plan submission, null when they never sent one. */
  latest: LatestSubmission | null;
  /**
   * What My week asks them to send: "noUniPlan" while they have no Uni plan on file (the No Uni
   * plan flag), "outOfDate" while it is out of date and no submission is pending (paused or not),
   * else null.
   */
  ask: Extract<ScheduleFlag, "noUniPlan" | "outOfDate"> | null;
};

/**
 * The Student's Uni plan with its freshness and latest submission, in one read of the Student; null
 * when there is no such Student or the caller can't read it. Staff may read any Student's, a
 * Student account only its own.
 */
export async function withStatus(supabase: Client, studentId: number): Promise<UniPlanWithStatus | null> {
  const id = idArg(studentId);
  const [{ data: student, error }, settings, changed, holidayMode, locations] = await Promise.all([
    readStudent(supabase, id, `${PLAN_COLUMNS}, latest:uni_plan_submissions(id, status, submitted_at, reviewed_at, reason)`)
      .order("submitted_at", { referencedTable: "latest", ascending: false })
      .order("id", { referencedTable: "latest", ascending: false })
      .limit(1, { referencedTable: "latest" })
      .maybeSingle(),
    getSettings(supabase),
    // Refused for another Student's, who reads as missing below: settle it, rethrow if found.
    lastChanged(supabase, id).then(
      (at) => ({ at }),
      (refused: unknown) => ({ refused }),
    ),
    holiday.at(supabase),
    getLocations(supabase),
  ]);
  throwFor(error, {});
  if (!student) return null;
  if ("refused" in changed) throw changed.refused;

  const plan = planOf(student, holidayMode, locations);
  const latest = student.latest[0] ?? null;
  const expectedFrom = settings.uni_plans_expected_from;
  const outOfDate = isOutOfDate(expectedFrom, changed.at, student.is_active);
  const noUniPlan = lacksUniPlan(plan.entries.length, latest?.status ?? null);
  return {
    ...plan,
    expectedFrom,
    lastChanged: changed.at,
    outOfDate,
    latest,
    ask: noUniPlan ? "noUniPlan" : outOfDate && latest?.status !== "pending" ? "outOfDate" : null,
  };
}

/**
 * When the Student's Uni plan last changed (an ISO timestamp), or null when it was never entered
 * or there is no such Student. Adding, editing and removing entries count, and so does confirming
 * a Uni plan submission, even one identical to the plan; Travel time and pausing don't. Staff may
 * read any Student's, a Student account only its own (refused with errors.forbidden otherwise).
 */
export async function lastChanged(supabase: Client, studentId: number): Promise<string | null> {
  const { data } = check(await supabase.rpc("uni_plan_last_changed", { p_student: idArg(studentId) }));
  return (data[0]?.changed_at as string | null | undefined) ?? null;
}

/**
 * When each readable Student's Uni plan last changed, by Student id (null: never). Staff get
 * every Student, a Student account only itself.
 */
export async function lastChangedAll(supabase: Client): Promise<Map<number, string | null>> {
  const { data } = check(await supabase.rpc("uni_plan_last_changed"));
  // The generated type can't see that the left join leaves changed_at null for "never".
  return new Map(data.map((r) => [r.student_id, r.changed_at as string | null]));
}

/**
 * Sets "Uni plans expected from" (admins; a "YYYY-MM-DD" day), or clears it with "" or null:
 * Uni plans not changed since that day are out of date.
 */
export async function setExpectedFrom(supabase: Client, day: string | null): Promise<void> {
  if (day && !isDayKey(day)) throw new UserError("errors.invalidDate");
  const { data } = check(
    await supabase
      .from("schedules_settings")
      .update({ uni_plans_expected_from: day || null })
      .gt("facility_id", 0)
      .select("facility_id"),
  );
  if (!data.length) throw new UserError("errors.forbidden");
}

/**
 * The ids of the readable Students whose Uni plan is missing: empty and not paused, so it can't
 * say whether they are at Uni. None while Holiday mode pauses every plan at `instant` (default: now).
 * The board's reading; the Uni plans section's "No Uni plan" flag is `lacksUniPlan` below.
 */
export async function missing(supabase: Client, instant: Date = new Date()): Promise<Set<number>> {
  const [holidayMode, { data: students }] = await Promise.all([
    holiday.at(supabase, instant),
    supabase
      .from("students")
      .select("id, student_schedule_entries(count)")
      .eq("outside_paused", false)
      .then(check),
  ]);
  if (holidayMode) return new Set();
  return new Set(students.filter((s) => s.student_schedule_entries[0]?.count === 0).map((s) => s.id));
}

// ── Needs attention ──────────────────────────────────────────
// Schedules' kinds of Needs attention (docs/CONTEXT.md). The roster's (No Group, No Student
// account) are the Core's, `students.list` in lib/students.ts.

/**
 * Whether a Student has no Uni plan on file (the "No Uni plan" flag, and what My week asks them
 * to send): it is empty and their latest submission wasn't confirmed, since a confirmed empty
 * submission means "no uni classes". Not `missing`, the board's reading.
 */
function lacksUniPlan(uniEntries: number, latestSubmission: SubmissionStatus | null): boolean {
  return uniEntries === 0 && latestSubmission !== "confirmed";
}

/**
 * Whether a Uni plan is out of date (docs/CONTEXT.md): "Uni plans expected from" is set and the
 * plan last changed before the start of that day in facility time, or never. With no date set,
 * nothing is, and an inactive Student's never is. A flag only: the resolution rule ignores it.
 */
function isOutOfDate(expectedFrom: string | null, lastChanged: string | null, isActive: boolean): boolean {
  if (expectedFrom === null || !isActive) return false;
  // Both are facility-local "YYYY-MM-DD", so they compare as strings.
  return lastChanged === null || localDayKey(lastChanged) < expectedFrom;
}

type RowGroup = { id: number; name: string; color: string | null; kind: GroupKind };

/** One row of the Uni plans section's status table: an active Student's Uni plan status. */
export type UniPlanStatusRow = {
  id: number;
  publicId: string;
  name: string;
  /** Their Group; null when they have none (Clubs don't count). */
  group: RowGroup | null;
  /** How many entries their Uni plan has. */
  uniEntries: number;
  /** When their Uni plan last changed (an ISO timestamp); null for never. */
  lastChanged: string | null;
  /** Their schedule flags, in the order the section offers them. */
  flags: ScheduleFlag[];
};

/**
 * The Uni plans section's status table (`/submissions`): every active Student's Uni plan status,
 * and the count of each schedule flag. The Group filter (a Group or Club id) narrows both the rows
 * and the counts to its members; the flag filter then narrows the rows only, so the counts keep
 * saying what the other filters would show. Rows are A–Z by `name`, or by last change (never is
 * the oldest) with ties by name. `total` is how many active Students there are, unfiltered.
 * RLS scopes the Students (staff: every one).
 */
export async function statusAll(
  supabase: Client,
  {
    groupId,
    flag,
    sort,
    name,
    compare,
  }: {
    groupId: number | null;
    flag: ScheduleFlag | null;
    sort: UniPlanSort;
    /** A Student's name as listed and sorted. */
    name: (first: string, last: string) => string;
    compare: (a: string, b: string) => number;
  },
): Promise<{ expectedFrom: string | null; total: number; rows: UniPlanStatusRow[]; counts: Record<ScheduleFlag, number> }> {
  const [{ data: students }, settings, changed] = await Promise.all([
    supabase
      .from("students")
      .select(
        "id, public_id, first_name, last_name, outside_paused, travel_minutes, group_members(groups(id, name, color, kind)), student_schedule_entries(count), latest:uni_plan_submissions(status)",
      )
      .eq("is_active", true)
      // The latest submission of any status.
      .order("submitted_at", { referencedTable: "latest", ascending: false })
      .order("id", { referencedTable: "latest", ascending: false })
      .limit(1, { referencedTable: "latest" })
      .then(check),
    getSettings(supabase),
    lastChangedAll(supabase),
  ]);
  const expectedFrom = settings.uni_plans_expected_from;

  const counts: Record<ScheduleFlag, number> = { noUniPlan: 0, outOfDate: 0, noTravelTime: 0, paused: 0 };
  const inGroup = students
    .map((s) => ({ s, groups: s.group_members.flatMap((m) => (m.groups ? [m.groups] : [])) }))
    .filter(({ groups }) => groupId === null || groups.some((g) => g.id === groupId))
    .map(({ s, groups }): UniPlanStatusRow => {
      const uniEntries = s.student_schedule_entries[0]?.count ?? 0;
      const lastChanged = changed.get(s.id) ?? null;
      const on: Record<ScheduleFlag, boolean> = {
        noUniPlan: lacksUniPlan(uniEntries, s.latest[0]?.status ?? null),
        outOfDate: isOutOfDate(expectedFrom, lastChanged, true),
        noTravelTime: s.travel_minutes === null,
        paused: s.outside_paused,
      };
      const flags = SCHEDULE_FLAGS.filter((f) => on[f]);
      for (const f of flags) counts[f]++;
      return {
        id: s.id,
        publicId: s.public_id,
        name: name(s.first_name, s.last_name),
        group: groups.find((g) => g.kind === "group") ?? null,
        uniEntries,
        lastChanged,
        flags,
      };
    });

  const at = (changedAt: string | null) => (changedAt === null ? -Infinity : Date.parse(changedAt));
  const sign = sort === "asc" ? 1 : sort === "desc" ? -1 : 0;
  const rows = inGroup
    .filter((r) => flag === null || r.flags.includes(flag))
    .sort((a, b) => {
      const [x, y] = [at(a.lastChanged), at(b.lastChanged)];
      // Equal also covers two "never" (-Infinity), whose difference would be NaN.
      return (x === y ? 0 : sign * (x < y ? -1 : 1)) || compare(a.name, b.name);
    });
  return { expectedFrom, total: students.length, rows, counts };
}
