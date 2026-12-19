// Attendance's managed lists (docs/CONTEXT.md, "Roll call title" and "Roll call mark"): the titles
// a Roll call is started under and the marks staff give each student, in their list order; and
// Attendance's one-row settings, the Rate band levels.
//
//   import * as lists from "@/modules/attendance/lists";
//   const titles = lists.active(await lists.titles(supabase)); // what a picker offers
//   await lists.retireMark(supabase, id, true);
//
// Every function takes the caller's Supabase client and does no role checks: RLS lets staff read
// and only admins write, and the database keeps the seeded marks (present, absent, excused) from
// being deleted or retired and a used entry from being deleted. Ids may come straight from a form:
// they are checked here.
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { markCode } from "./marking";
import { isPercentStep, type Levels, type RateMark } from "./rate";

/** One entry of either list. A retired one (`retiredAt` set) is kept for old Roll calls. */
export type ListEntry = { id: number; name: string; position: number; retiredAt: string | null };

/**
 * `usualTime`: the facility-local time of day ("HH:MM") the title is usually taken at, or null; New
 * roll call preselects the title nearest to it (./title-suggestion.ts).
 */
export type RollCallTitle = ListEntry & { usualTime: string | null };

/** The fixed keys of the three seeded marks, which always exist. */
export type MarkKey = "present" | "absent" | "excused";

/** `code`: 1–2 lowercase letters or digits, unique among all marks (retired ones included). */
export type RollCallMark = ListEntry & { key: MarkKey | null; code: string; color: string };

/**
 * A mark with its Mark weight: a percentage in steps of 5 (0–100), or null for Not counted;
 * present is always 100 and absent always 0 (docs/CONTEXT.md, "Mark weight"). Staff only: a Roll
 * call taker never sees weights.
 */
export type WeightedMark = RollCallMark & { weight: number | null };

/** The entries a picker offers: those not retired, in list order. */
export const active = <T extends ListEntry>(list: readonly T[]): T[] => list.filter((e) => e.retiredAt === null);

const ORDER = [
  ["position", { ascending: true }],
  ["name", { ascending: true }],
  ["id", { ascending: true }],
] as const;

/** Every Roll call title, retired ones included, in list order. */
export async function titles(supabase: Supabase): Promise<RollCallTitle[]> {
  let query = supabase.from("roll_call_titles").select("id, name, position, usual_time, retired_at");
  for (const [column, opts] of ORDER) query = query.order(column, opts);
  const { data } = check(await query);
  return data.map((t) => ({
    id: t.id,
    name: t.name,
    position: t.position,
    usualTime: t.usual_time?.slice(0, 5) ?? null,
    retiredAt: t.retired_at,
  }));
}

/**
 * The ids of the titles a Roll call started today (facility-local) is under, leaving out
 * `exceptRollCallId` (the one being taken) and untouched ones. Anyone who takes Roll calls gets
 * every such title, also a Roll call taker who can't read those Roll calls.
 */
export async function usedToday(supabase: Supabase, exceptRollCallId?: number): Promise<number[]> {
  const { data } = check(
    await supabase.rpc("roll_call_titles_used_today", exceptRollCallId === undefined ? {} : { p_except: idArg(exceptRollCallId) }),
  );
  return data;
}

/** Every Roll call mark, retired ones included, in list order, without weights (`weightedMarks`). */
export async function marks(supabase: Supabase): Promise<RollCallMark[]> {
  let query = supabase.from("roll_call_marks").select("id, key, name, code, color, position, retired_at");
  for (const [column, opts] of ORDER) query = query.order(column, opts);
  const { data } = check(await query);
  return data.map((m) => ({
    id: m.id,
    key: m.key as MarkKey | null,
    name: m.name,
    code: m.code,
    color: m.color,
    position: m.position,
    retiredAt: m.retired_at,
  }));
}

/**
 * Every Roll call mark with its Mark weight, as `marks`. Staff only: no client selects the weight
 * column, and the database hands weights to staff alone (for anyone else, every mark reads as Not
 * counted).
 */
export async function weightedMarks(supabase: Supabase): Promise<WeightedMark[]> {
  const [list, data] = await Promise.all([marks(supabase), markWeights(supabase)]);
  const weights = new Map(data.map((w) => [w.id, w.weight]));
  return list.map((m) => ({ ...m, weight: weights.get(m.id) ?? null }));
}

/** Every Roll call mark's id and Mark weight, retired ones included: all a rate needs. Staff only (empty for anyone else). */
export async function markWeights(supabase: Supabase): Promise<RateMark[]> {
  return (await supabase.rpc("roll_call_mark_weights").then(check)).data;
}

type Table = "roll_call_titles" | "roll_call_marks";

/** What each list's errors read as. A used entry is referenced `on delete restrict` (23503). */
const ERRORS: Record<Table, Record<string, UserError["key"]>> = {
  roll_call_titles: { "23505": "attendance.errors.titleTaken", "23514": "errors.nameRequired", "23503": "attendance.errors.inUse" },
  roll_call_marks: { "23505": "attendance.errors.markTaken", "23514": "attendance.errors.seededMark", "23503": "attendance.errors.inUse" },
};

/** A mark's code, weight and Mark links break their own constraints, told apart from the name's by their names. */
const MARK_ERRORS: { code: string; constraint: string; key: UserError["key"] }[] = [
  { code: "23505", constraint: "roll_call_marks_facility_code_idx", key: "attendance.errors.codeTaken" },
  { code: "23514", constraint: "roll_call_marks_code_check", key: "attendance.errors.codeInvalid" },
  { code: "23514", constraint: "roll_call_marks_weight_check", key: "attendance.errors.weightInvalid" },
  { code: "23514", constraint: "roll_call_marks_fixed_weight", key: "attendance.errors.weightFixed" },
  // A mark's edit sets its Mark links too (`updateMark`).
  { code: "23505", constraint: "roll_call_mark_locations_facility_location_key", key: "attendance.errors.locationLinked" },
  { code: "23503", constraint: "roll_call_mark_locations_location_facility_fkey", key: "errors.invalidSelection" },
  { code: "23503", constraint: "roll_call_mark_locations_mark_facility_fkey", key: "errors.invalidSelection" },
];

function throwListError(table: Table, error: { message: string; code?: string; details?: string | null } | null) {
  const text = error ? `${error.message} ${error.details ?? ""}` : "";
  const markError =
    table === "roll_call_marks" ? MARK_ERRORS.find((e) => e.code === error?.code && text.includes(e.constraint)) : undefined;
  if (markError) throw new UserError(markError.key);
  throwFor(error, ERRORS[table]);
}

function name(value: string) {
  const trimmed = value.trim();
  if (!trimmed) throw new UserError("errors.nameRequired");
  return trimmed;
}

/** A submitted usual time: empty is none; otherwise "HH:MM" (24-hour). */
function usualTime(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) throw new UserError("attendance.errors.usualTimeInvalid");
  return trimmed;
}

function colour(value: string) {
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new UserError("attendance.errors.invalidColour");
  return value.toLowerCase();
}

/** A mark's code, trimmed, lowercased and composed: 1–2 letters or digits (`markCode`). */
function code(value: string) {
  const checked = markCode(value);
  if (checked === null) throw new UserError("attendance.errors.codeInvalid");
  return checked;
}

/** The place after the list's last entry. */
async function nextPosition(supabase: Supabase, table: Table): Promise<number> {
  const { data } = check(await supabase.from(table).select("position").order("position", { ascending: false }).limit(1));
  return (data[0]?.position ?? 0) + 1;
}

// Both tables share the columns written here, except the colour and code, which only marks have;
// the queries are typed as the marks table, the wider of the two.
const from = (supabase: Supabase, table: Table) => supabase.from(table as "roll_call_marks");

/** A new entry of either list: a title is just its name; a mark also has its colour and code. */
type NewEntry =
  | { table: "roll_call_titles"; row: { name: string; usual_time: string | null } }
  | { table: "roll_call_marks"; row: { name: string; color: string; code: string } };

async function insert(supabase: Supabase, { table, row }: NewEntry): Promise<number> {
  const position = await nextPosition(supabase, table);
  const { data, error } =
    table === "roll_call_marks"
      ? await supabase.from(table).insert({ ...row, position }).select("id").single()
      : await supabase.from(table).insert({ ...row, position }).select("id").single();
  throwListError(table, error);
  return data!.id;
}

/** What `update` may change on an entry of each list. */
type EntryPatch = {
  roll_call_titles: { name?: string; usual_time?: string | null; retired_at?: string | null };
  roll_call_marks: { name?: string; color?: string; code?: string; retired_at?: string | null };
};

/** Updates one entry; an id the caller can't change (or none) is an invalid selection. */
async function update<T extends Table>(supabase: Supabase, table: T, id: number, patch: EntryPatch[T]): Promise<void> {
  // `from` types every table as roll_call_marks; `patch` is checked against its own table above.
  const { data, error } = await from(supabase, table)
    .update(patch as EntryPatch["roll_call_marks"])
    .eq("id", idArg(id))
    .select("id");
  throwListError(table, error);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

async function remove(supabase: Supabase, table: Table, id: number): Promise<void> {
  const { data, error } = await supabase.from(table).delete().eq("id", idArg(id)).select("id");
  throwListError(table, error);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

async function move(supabase: Supabase, fn: "move_roll_call_title" | "move_roll_call_mark", id: number, up: boolean) {
  const { error } = await supabase.rpc(fn, { p_id: idArg(id), p_up: up });
  throwFor(error, { "22023": "errors.invalidSelection" });
}

/** What an admin sets on a title: its name and, optionally, its usual time ("HH:MM", "" for none). */
export type TitleInput = { name: string; usualTime?: string };

const titleRow = (title: TitleInput) => ({ name: name(title.name), usual_time: usualTime(title.usualTime ?? "") });

/** Adds a title at the end of the list; returns its id. */
export const addTitle = async (supabase: Supabase, title: TitleInput) => insert(supabase, { table: "roll_call_titles", row: titleRow(title) });

/** Renames a title and sets its usual time (none when `usualTime` is left out or empty). */
export const updateTitle = async (supabase: Supabase, id: number, title: TitleInput) => update(supabase, "roll_call_titles", id, titleRow(title));

/** Moves a title one place up or down; at an end of the list nothing changes. */
export const moveTitle = async (supabase: Supabase, id: number, up: boolean) => move(supabase, "move_roll_call_title", id, up);

/** Retires a title (hidden from the picker, kept on old Roll calls), or brings it back. */
export const retireTitle = async (supabase: Supabase, id: number, retired: boolean) =>
  update(supabase, "roll_call_titles", id, { retired_at: retired ? new Date().toISOString() : null });

/** Deletes a title no Roll call uses; a used one can only be retired. */
export const deleteTitle = async (supabase: Supabase, id: number) => remove(supabase, "roll_call_titles", id);

/** What an admin sets on a mark. The code is trimmed and lowercased before it's saved. */
export type MarkInput = { name: string; color: string; code: string };

const markRow = (mark: MarkInput) => ({ name: name(mark.name), color: colour(mark.color), code: code(mark.code) });

/** Adds a mark at the end of the list; returns its id. */
export const addMark = async (supabase: Supabase, mark: MarkInput) => insert(supabase, { table: "roll_call_marks", row: markRow(mark) });

/**
 * A mark's edit: its name, colour and code, and optionally its Mark weight (left out, as for
 * present and absent, it stays) and its Mark links (exactly these Locations; left out, they stay).
 */
export type MarkEdit = MarkInput & { weight?: number | null; locationIds?: readonly unknown[] };

/**
 * Renames, recolours and recodes a mark, a seeded one included, and sets its Mark weight and Mark
 * links when `edit` has them: all at once or, on any error (an invalid or fixed weight, a Location
 * linked to another mark), nothing at all, History included. The weight applies to the mark's
 * past uses too (ADR 0010); present and absent keep 100 and 0.
 */
export async function updateMark(supabase: Supabase, id: number, edit: MarkEdit): Promise<void> {
  const row = markRow(edit);
  const setWeight = edit.weight !== undefined;
  if (setWeight && !isMarkWeight(edit.weight)) throw new UserError("attendance.errors.weightInvalid");
  const setLocations = edit.locationIds !== undefined;
  const { error } = await supabase.rpc("update_roll_call_mark", {
    p_id: idArg(id),
    p_name: row.name,
    p_color: row.color,
    p_code: row.code,
    p_set_weight: setWeight,
    // null is Not counted; the generated type can't see that the argument takes it.
    p_weight: (setWeight ? edit.weight : null) as number,
    p_set_locations: setLocations,
    p_location_ids: setLocations ? [...new Set(edit.locationIds!.map(idArg))] : [],
  });
  if (error?.code === "22023") throw new UserError("errors.invalidSelection");
  if (error?.code === "42501") throw new UserError("errors.forbidden");
  throwListError("roll_call_marks", error);
}

/** Moves a mark one place up or down; present and absent don't move, and nothing moves above them. */
export const moveMark = async (supabase: Supabase, id: number, up: boolean) => move(supabase, "move_roll_call_mark", id, up);

/** Retires a mark or brings it back. The seeded marks can't be retired. */
export const retireMark = async (supabase: Supabase, id: number, retired: boolean) =>
  update(supabase, "roll_call_marks", id, { retired_at: retired ? new Date().toISOString() : null });

/** Deletes a mark no Roll call uses. The seeded marks can't be deleted. */
export const deleteMark = async (supabase: Supabase, id: number) => remove(supabase, "roll_call_marks", id);

/** Whether `weight` is a Mark weight: null (Not counted) or a whole percentage 0–100 in steps of 5. */
export const isMarkWeight = (weight: unknown): weight is number | null => weight === null || isPercentStep(weight);

/**
 * The Rate band levels (docs/CONTEXT.md, "Rate band"), from Attendance's one-row settings. Staff
 * only: for anyone else RLS hides the row, and this is null rather than an error.
 */
export async function rateLevels(supabase: Supabase): Promise<Levels | null> {
  const { data } = check(await supabase.from("attendance_settings").select("yellow_from, green_from").maybeSingle());
  return data && levelsOf(data);
}

/** The Rate band levels from how the database stores them: yellow from `lower`, green from `upper`. */
export const levelsOf = ({ yellow_from, green_from }: { yellow_from: number; green_from: number }): Levels => ({ lower: yellow_from, upper: green_from });

/** Whether `levels` are Rate band levels: whole percentages 0–100 in steps of 5, the lower below the upper. */
export const isRateLevels = ({ lower, upper }: Levels): boolean => isPercentStep(lower) && isPercentStep(upper) && lower < upper;

/** Sets both Rate band levels. They apply to every rate shown from then on. Admins only. */
export async function setRateLevels(supabase: Supabase, levels: Levels): Promise<void> {
  if (!isRateLevels(levels)) throw new UserError("attendance.errors.levelsInvalid");
  const { data, error } = await supabase
    .from("attendance_settings")
    .update({ yellow_from: levels.lower, green_from: levels.upper })
    .gt("facility_id", 0)
    .select("facility_id");
  if (error?.code === "23514") throw new UserError("attendance.errors.levelsInvalid");
  check({ data, error });
  if (!data?.length) throw new UserError("errors.forbidden");
}

// ── Attendance Settings ───────────────────────────────────────

/** A title in Settings: `used` when a Roll call is under it, so it can only be retired, not deleted. */
export type SettingsTitle = RollCallTitle & { used: boolean };

/**
 * A mark in Settings: `used` when a student has it in a Roll call; `locationIds`, its Mark links
 * (docs/CONTEXT.md, "Mark link"; ADR 0009), the Locations whose Exceptions prefill it, in id
 * order. A Location's name and colour come from Schedules' board read.
 */
export type SettingsMark = WeightedMark & { used: boolean; locationIds: number[] };

/** `levels`: the Rate band levels, null for a caller RLS hides them from. */
export type AttendanceSettings = { titles: SettingsTitle[]; marks: SettingsMark[]; levels: Levels | null };

/**
 * Everything Attendance's category of Settings shows: every title and mark, retired ones included,
 * in list order, each mark with its weight and Mark links, which entries are in use, and the Rate
 * band levels. A fixed handful of queries, whatever the lists' length. Staff only, as
 * `weightedMarks`.
 */
export async function settings(supabase: Supabase): Promise<AttendanceSettings> {
  const [titleList, markList, { data: links }, { data: used }, levels] = await Promise.all([
    titles(supabase),
    weightedMarks(supabase),
    supabase.from("roll_call_mark_locations").select("mark_id, location_id").order("location_id").then(check),
    supabase.rpc("roll_call_lists_used").then(check),
    rateLevels(supabase),
  ]);
  const usedIds = { title: new Set<number>(), mark: new Set<number>() };
  for (const { list, id } of used) (list === "title" ? usedIds.title : usedIds.mark).add(id);
  const linked = new Map<number, number[]>();
  for (const { mark_id, location_id } of links) linked.set(mark_id, [...(linked.get(mark_id) ?? []), location_id]);
  return {
    titles: titleList.map((t) => ({ ...t, used: usedIds.title.has(t.id) })),
    marks: markList.map((m) => ({ ...m, used: usedIds.mark.has(m.id), locationIds: linked.get(m.id) ?? [] })),
    levels,
  };
}
