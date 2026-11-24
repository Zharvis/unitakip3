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
import { isOutOfDate } from "@/modules/schedules/needs-attention";
import { isDayKey } from "@/lib/time";
import { type PlanEntry, parsePlanEntries, parsePlanEntry, planEntryFromRow } from "@/modules/schedules/plan-entry";

type Client = SupabaseClient<Database>;
type Location = Database["public"]["Tables"]["locations"]["Row"];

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
  check(await supabase.from("student_schedule_entries").insert(rows));
}

/** Replaces one Uni plan entry. */
export async function update(supabase: Client, entryId: number, entry: unknown): Promise<void> {
  check(await supabase.from("student_schedule_entries").update(parsePlanEntry(entry)).eq("id", idArg(entryId)));
}

/** Deletes one Uni plan entry. */
export async function remove(supabase: Client, entryId: number): Promise<void> {
  check(await supabase.from("student_schedule_entries").delete().eq("id", idArg(entryId)));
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

/** The Student's Uni plan, or null when there is no such Student or the caller can't read it. */
export async function of(supabase: Client, studentId: number): Promise<UniPlan | null> {
  const [{ data: student, error }, holidayMode, locations] = await Promise.all([
    supabase
      .from("students")
      .select("outside_paused, travel_minutes, student_schedule_entries(id, weekday, start_time, end_time, title)")
      .eq("id", studentId)
      .order("weekday", { referencedTable: "student_schedule_entries" })
      .order("start_time", { referencedTable: "student_schedule_entries" })
      .maybeSingle(),
    holiday.at(supabase),
    getLocations(supabase),
  ]);
  // Not check(): that would type a missing Student as present.
  throwFor(error, {});
  if (!student) return null;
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

/** "Uni plans expected from" (as "YYYY-MM-DD", null when not set), as `outOfDate` reads it against. */
type Freshness = { expectedFrom: string | null };

/**
 * Whether the Student's Uni plan is out of date (`isOutOfDate` in modules/schedules/needs-attention.ts), with
 * when it last changed; false for an inactive Student, or when there is no such Student.
 */
export async function outOfDate(
  supabase: Client,
  studentId: number,
): Promise<Freshness & { lastChanged: string | null; outOfDate: boolean }> {
  const [settings, changed, { data: student }] = await Promise.all([
    getSettings(supabase),
    lastChanged(supabase, studentId),
    supabase.from("students").select("is_active").eq("id", idArg(studentId)).maybeSingle().then(check),
  ]);
  const expectedFrom = settings.uni_plans_expected_from;
  return {
    expectedFrom,
    lastChanged: changed,
    outOfDate: isOutOfDate(expectedFrom, changed, student?.is_active ?? false),
  };
}

/**
 * `outOfDate` for every readable Student: when each plan last changed (null: never) and the ids of
 * the out-of-date ones.
 */
export async function outOfDateAll(
  supabase: Client,
): Promise<Freshness & { lastChanged: Map<number, string | null>; outOfDate: Set<number> }> {
  const [settings, changed, { data: students }] = await Promise.all([
    getSettings(supabase),
    lastChangedAll(supabase),
    supabase.from("students").select("id, is_active").then(check),
  ]);
  const expectedFrom = settings.uni_plans_expected_from;
  const stale = students.filter((s) => isOutOfDate(expectedFrom, changed.get(s.id) ?? null, s.is_active));
  return { expectedFrom, lastChanged: changed, outOfDate: new Set(stale.map((s) => s.id)) };
}

/**
 * Sets "Uni plans expected from" (admins; a "YYYY-MM-DD" day), or clears it with "" or null:
 * Uni plans not changed since that day are out of date.
 */
export async function setExpectedFrom(supabase: Client, day: string | null): Promise<void> {
  if (day && !isDayKey(day)) throw new UserError("errors.invalidDate");
  check(await supabase.from("schedules_settings").update({ uni_plans_expected_from: day || null }).eq("id", 1));
}

/**
 * The ids of the readable Students whose Uni plan is missing: empty and not paused, so it can't
 * say whether they are at Uni. None while Holiday mode pauses every plan at `instant` (default: now).
 * The board's reading; the student list's "No Uni plan" flag is `lacksUniPlan` (modules/schedules/needs-attention.ts).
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
