// A Plan entry: one weekly slot of a Uni plan, a Group plan or a Uni plan submission (see
// docs/CONTEXT.md). This module owns its shape, its time format and the rules for a valid entry,
// whatever form the input arrives in: the staff plan editor's form, the student's submission
// JSON, or a database row. The database checks the same rules again (table checks and
// submit_uni_plan()).

import { UserError, idArg, optStr, str } from "@/lib/action";
import { hhmm, normalizeTime } from "@/lib/time";

/** Times are "HH:mm" (start before end, same day); weekday is 1 (Mon) – 7 (Sun). */
export type PlanEntry = { weekday: number; start_time: string; end_time: string; title: string | null };

/** What changes when several entries are edited at once: everything but the day, which each keeps. */
export type PlanEntryChange = Omit<PlanEntry, "weekday">;

/** Validates one entry from untrusted input (e.g. parsed JSON). Throws a UserError. */
export function parsePlanEntry(raw: unknown): PlanEntry {
  if (typeof raw !== "object" || raw === null) throw new UserError("errors.invalidPlan");
  const { weekday, start_time, end_time, title } = raw as Record<string, unknown>;
  if (!isWeekday(weekday)) throw new UserError("errors.pickWeekday");
  const times = parseTimes(start_time, end_time);
  if (title !== null && title !== undefined && typeof title !== "string") throw new UserError("errors.invalidPlan");
  return { weekday, ...times, title: title?.trim() || null };
}

/** Validates a change to several entries from untrusted input. Throws a UserError. */
export function parsePlanEntryChange(raw: unknown): PlanEntryChange {
  if (typeof raw !== "object" || raw === null) throw new UserError("errors.invalidPlan");
  const { start_time, end_time, title } = parsePlanEntry({ ...raw, weekday: 1 });
  return { start_time, end_time, title };
}

/** The ids of the entries one change goes to (one, or the same entry on other weekdays), at most `max`. */
export function entryIdsArg(raw: unknown, { max }: { max: number }): number[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > max) throw new UserError("errors.invalidSelection");
  return [...new Set(raw.map(idArg))];
}

/** The "add" form: one entry per ticked weekday, all with the same times and title. */
export function planEntriesFromForm(form: FormData): PlanEntry[] {
  const times = parseTimes(str(form, "start_time"), str(form, "end_time"));
  const title = optStr(form, "title");
  return formWeekdays(form).map((weekday) => ({ weekday, ...times, title }));
}

/** The "edit" form: exactly one weekday. */
export function planEntryFromForm(form: FormData): PlanEntry {
  const days = formWeekdays(form);
  if (days.length !== 1) throw new UserError("errors.pickOneWeekday");
  return { weekday: days[0], ...parseTimes(str(form, "start_time"), str(form, "end_time")), title: optStr(form, "title") };
}

/** An array of entries from untrusted input (e.g. Server Action arguments), at most `max`. */
export function parsePlanEntries(raw: unknown, { max }: { max: number }): PlanEntry[] {
  if (!Array.isArray(raw)) throw new UserError("errors.invalidPlan");
  if (raw.length > max) throw new UserError("errors.tooManyEntries", { max });
  return raw.map(parsePlanEntry);
}

/** A JSON array of entries, as the student's Uni plan editor sends it. */
export function planEntriesFromJson(json: string, { max }: { max: number }): PlanEntry[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new UserError("errors.invalidPlan");
  }
  return parsePlanEntries(raw, { max });
}

/** A row read from the database ("HH:mm:ss" times), with its times as "HH:mm". Other fields are kept. */
export function planEntryFromRow<R extends { start_time: string; end_time: string }>(row: R): R {
  return { ...row, start_time: hhmm(row.start_time), end_time: hhmm(row.end_time) };
}

/**
 * "The same entry" on the plan's other weekdays: entries with the same times, title and location
 * (the plan editor offers to apply an edit to them too, e.g. a class held Monday to Thursday). A
 * title that only differs by surrounding space or being empty is the same title. In week order.
 */
export function sameEntryOtherDays<E extends PlanEntry & { location_id?: number | null }>(entry: E, entries: readonly E[]): E[] {
  const title = (e: PlanEntry) => e.title?.trim() || null;
  return entries
    .filter(
      (e) =>
        e.weekday !== entry.weekday &&
        e.start_time === entry.start_time &&
        e.end_time === entry.end_time &&
        title(e) === title(entry) &&
        (e.location_id ?? null) === (entry.location_id ?? null),
    )
    .sort((a, b) => a.weekday - b.weekday);
}

// ── Internals ─────────────────────────────────────────────────

function isWeekday(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 7;
}

function parseTimes(start: unknown, end: unknown) {
  const start_time = typeof start === "string" ? normalizeTime(start) : null;
  const end_time = typeof end === "string" ? normalizeTime(end) : null;
  if (!start_time || !end_time) throw new UserError("errors.invalidTimes");
  if (start_time >= end_time) throw new UserError("errors.endAfterStart");
  return { start_time, end_time };
}

function formWeekdays(form: FormData) {
  const days = form.getAll("weekday").map(Number).filter(isWeekday);
  if (days.length === 0) throw new UserError("errors.pickWeekday");
  return [...new Set(days)];
}
