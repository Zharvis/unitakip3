// The Exceptions module (see docs/CONTEXT.md, "Exception"): one-off, dated entries for one Student
// that override everything else for their window (step 1 of the resolution rule). It is the one
// place that reads and changes Exceptions.
//
//   import * as exceptions from "@/modules/schedules/exceptions";
//   await exceptions.add(supabase, studentId, exceptions.fieldsFromForm(form));
//   const { added, skipped } = await exceptions.add(supabase, studentIds, fields);
//
// Every function takes the caller's Supabase client and does no role checks: RLS decides (staff
// and admins write every Exception, a Student account only reads its own). Commands check their
// input, so Server Actions only check the role, read the form and call one command. Authorship
// and History come from the table's triggers.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { check, idArg, parseId, throwFor, UserError } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import type { ExceptionFields } from "@/modules/schedules/exception-times";
import { localToDate } from "@/lib/time";

type Client = SupabaseClient<Database>;

/** An Exception as read. */
export type Exception = {
  id: number;
  studentId: number;
  /** ISO instants. */
  startsAt: string;
  endsAt: string;
  title: string;
  note: string | null;
  location: { id: number; name: string; color: string | null };
  createdAt: string;
  /** Who added it, when the caller may read their profile. */
  creator: { name: string } | null;
};

// An unknown Student or location (deleted meanwhile, or a hand-made request) fails a foreign key.
const UNKNOWN = { "23503": "errors.invalidSelection" } as const;

// ── Commands ─────────────────────────────────────────────────
// Ids and fields may come straight from a client: they are checked here.

/** At most this many Students get an Exception in one add. */
export const MAX_STUDENTS = 100;

/** What an add for several Students did. */
export type AddResult = {
  /** The new Exceptions' ids, one per Student that got one. */
  ids: number[];
  added: number;
  /** Inactive Students in the selection, who got none. */
  skipped: number;
};

/**
 * Adds an Exception for one Student and returns its id; or, given a list of Students, gives each
 * active one their own Exception with the same fields, as if added one by one. Inactive Students
 * are skipped and repeated ids count once. All Exceptions are inserted in one statement, so either
 * every Student gets one or none does. Afterwards nothing links them.
 */
export async function add(supabase: Client, studentId: number, fields: unknown): Promise<number>;
export async function add(supabase: Client, studentIds: readonly unknown[], fields: unknown): Promise<AddResult>;
export async function add(supabase: Client, students: unknown, fields: unknown): Promise<number | AddResult> {
  if (!Array.isArray(students)) {
    const student_id = idArg(students);
    const row = toRow(fields);
    const { data, error } = await supabase
      .from("student_exceptions")
      .insert({ student_id, ...row })
      .select("id")
      .single();
    throwFor(error, UNKNOWN);
    return data!.id;
  }

  const ids = [...new Set(students.map(idArg))];
  if (ids.length === 0) throw new UserError("errors.pickStudents");
  if (ids.length > MAX_STUDENTS) throw new UserError("errors.tooManySelected", { max: MAX_STUDENTS });
  const row = toRow(fields);
  const { data: found } = check(await supabase.from("students").select("id, is_active").in("id", ids));
  if (found.length < ids.length) throw new UserError("errors.invalidSelection");
  const active = found.filter((s) => s.is_active).map((s) => s.id);
  let created: number[] = [];
  if (active.length) {
    const { data, error } = await supabase
      .from("student_exceptions")
      .insert(active.map((student_id) => ({ student_id, ...row })))
      .select("id");
    throwFor(error, UNKNOWN);
    created = data!.map((e) => e.id);
  }
  return { ids: created, added: created.length, skipped: ids.length - active.length };
}

/**
 * Changes an Exception's start, end, location, title and note. The Student can't change: to move
 * one, staff remove it and add it again, so History stays readable.
 */
export async function edit(supabase: Client, exceptionId: number, fields: unknown): Promise<void> {
  const id = idArg(exceptionId);
  const row = toRow(fields);
  const { data, error } = await supabase.from("student_exceptions").update(row).eq("id", id).select("id");
  throwFor(error, UNKNOWN);
  // RLS hides what the caller may not change, like a row that no longer exists.
  if (data!.length === 0) throw new UserError("errors.exceptionGone");
}

/** Deletes one Exception. */
export async function remove(supabase: Client, exceptionId: number): Promise<void> {
  const { data } = check(await supabase.from("student_exceptions").delete().eq("id", idArg(exceptionId)).select("id"));
  if (data.length === 0) throw new UserError("errors.exceptionGone");
}

/** A removed Exception's fields, as listed (instants as ISO strings), for putting it back with `restore`. */
export type RemovedException = {
  studentId: number;
  startsAt: string;
  endsAt: string;
  locationId: number;
  title: string;
  note: string | null;
};

/**
 * Puts a removed Exception back with the same student, times, location, title and note (Undo
 * after `remove`). It gets a new id, and its authorship is the caller's, as for any add.
 */
export async function restore(supabase: Client, removed: RemovedException): Promise<number> {
  if (typeof removed !== "object" || removed === null) throw new UserError("errors.invalidSelection");
  const { data, error } = await supabase
    .from("student_exceptions")
    .insert({ student_id: idArg(removed.studentId), ...toRow(removed, isoInstant) })
    .select("id")
    .single();
  throwFor(error, UNKNOWN);
  return data!.id;
}

// ── Queries ──────────────────────────────────────────────────

/** Exceptions that ended longer ago than this are no longer listed as a Student's recent ones. */
export const HIDE_AFTER_DAYS = 7;
const DAY_MS = 24 * 60 * 60_000;

/**
 * The Student's recent Exceptions, by start: running, upcoming, and those that ended less than
 * HIDE_AFTER_DAYS before `now` (they can still be corrected). Empty when the caller can't read them.
 */
export async function recentOf(supabase: Client, studentId: number, now: Date): Promise<Exception[]> {
  const since = new Date(now.getTime() - HIDE_AFTER_DAYS * DAY_MS);
  const { data } = check(
    await supabase
      .from("student_exceptions")
      .select(COLUMNS)
      .eq("student_id", studentId)
      .gte("ends_at", since.toISOString())
      .order("starts_at")
      .order("id"),
  );
  return data.map(fromRow);
}

/** An Exception in everyone's list, with its Student's name and public_id. */
export type PeriodException = Exception & { student: { publicId: string; firstName: string; lastName: string } };

/**
 * Everyone's Exceptions in a period, by start: those of active Students that end after `from` and
 * start before `until`, so running ones too. `groupId` narrows them to the current members of one
 * Group or Club, like the board's Group filter. Only what the caller may read.
 */
export async function inPeriod(
  supabase: Client,
  { from, until, groupId = null }: { from: Date; until: Date; groupId?: number | null },
): Promise<PeriodException[]> {
  let query = supabase
    .from("student_exceptions")
    .select(`${COLUMNS}, student:students!inner(public_id, first_name, last_name)`)
    .eq("student.is_active", true)
    .gt("ends_at", from.toISOString())
    .lt("starts_at", until.toISOString());
  if (groupId !== null) {
    const { data: members } = check(await supabase.from("group_members").select("student_id").eq("group_id", groupId));
    if (members.length === 0) return [];
    query = query.in(
      "student_id",
      members.map((m) => m.student_id),
    );
  }
  const { data } = check(await query.order("starts_at").order("id"));
  return data.map((e) => ({
    ...fromRow(e),
    student: { publicId: e.student.public_id, firstName: e.student.first_name, lastName: e.student.last_name },
  }));
}

const COLUMNS =
  "id, student_id, starts_at, ends_at, title, note, created_at, location:locations(id, name, color), creator:profiles!student_exceptions_created_by_fkey(full_name, email)" as const;

function fromRow(e: {
  id: number;
  student_id: number;
  starts_at: string;
  ends_at: string;
  title: string;
  note: string | null;
  created_at: string;
  location: Exception["location"];
  creator: { full_name: string | null; email: string } | null;
}): Exception {
  return {
    id: e.id,
    studentId: e.student_id,
    startsAt: new Date(e.starts_at).toISOString(),
    endsAt: new Date(e.ends_at).toISOString(),
    title: e.title,
    note: e.note,
    location: e.location,
    createdAt: e.created_at,
    creator: e.creator ? { name: e.creator.full_name || e.creator.email } : null,
  };
}

// ── Input ────────────────────────────────────────────────────

/** Reads the exception form's fields (starts_at, ends_at, location_id, title, note) for a command. */
export function fieldsFromForm(form: FormData): Record<keyof ExceptionFields, unknown> {
  const text = (key: string) => String(form.get(key) ?? "");
  return {
    startsAt: text("starts_at").trim(),
    endsAt: text("ends_at").trim(),
    // A malformed id goes through as text, for the command to reject.
    locationId: parseId(text("location_id").trim()) ?? text("location_id"),
    title: text("title"),
    note: text("note"),
  };
}

/** Checks the fields and turns them into a row's columns; `read` reads the times (facility-local by default). */
function toRow(fields: unknown, read: (value: unknown) => Date = instant) {
  if (typeof fields !== "object" || fields === null) throw new UserError("errors.invalidSelection");
  const f = fields as Record<string, unknown>;
  const startsAt = read(f.startsAt);
  const endsAt = read(f.endsAt);
  if (startsAt >= endsAt) throw new UserError("errors.endAfterStart");
  const title = typeof f.title === "string" ? f.title.trim() : "";
  if (!title) throw new UserError("errors.titleRequired");
  if (f.note != null && typeof f.note !== "string") throw new UserError("errors.invalidSelection");
  return {
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
    location_id: idArg(f.locationId),
    title,
    note: f.note?.trim() || null,
  };
}

/** An ISO instant, as an Exception is read. */
function isoInstant(value: unknown): Date {
  const at = typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value) : null;
  if (at && !Number.isNaN(at.getTime())) return at;
  throw new UserError("errors.invalidDateTime");
}

/** A facility-local "YYYY-MM-DDTHH:mm" that names a real date and time, as an instant. */
function instant(value: unknown): Date {
  const m = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value) : null;
  if (m) {
    const [y, mo, d, h, mi] = m.slice(1).map(Number);
    const probe = new Date(Date.UTC(y, mo - 1, d, h, mi));
    const real =
      probe.getUTCFullYear() === y &&
      probe.getUTCMonth() === mo - 1 &&
      probe.getUTCDate() === d &&
      probe.getUTCHours() === h &&
      probe.getUTCMinutes() === mi;
    if (real) return localToDate(m[0]);
  }
  throw new UserError("errors.invalidDateTime");
}
