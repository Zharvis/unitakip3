// The board-read module: where Students should be, as every screen asks it. It wraps the
// database functions that implement the resolution rule (board_at(), board_next(), see
// docs/CONTEXT.md) and returns described, timed Blocks in one shape, so the screens agree by
// construction.
//
//   import * as board from "@/modules/schedules/board";
//   const { t } = await getI18n();
//   const [now, next] = await Promise.all([board.now(supabase, t, instant, id), board.next(supabase, t, instant, id)]);
//   const everyone = await board.now(supabase, t, instant); // Map keyed by Student id
//
// `locations()` lists the Locations a Block's `locationId` points at, for screens outside Schedules
// that name or pick one.
//
// now, next, week and day (week narrowed to the instant's facility-local day) each answer for one
// Student when given its id, or for every readable active Student as a Map keyed by Student id.
//
// Every question takes the caller's translator, for the labels the module writes itself (travel:
// "To Uni", "From Uni"), and the caller's Supabase client. It does no role checks: RLS scopes the rows
// (staff read every Student, a Student account only itself and its own Groups and Clubs). It reads
// locations and Groups itself (memoised per request, lib/groups.ts and modules/schedules/data.ts) in parallel with the board
// read, and rejects on a database error.
import "server-only";
import { check } from "@/lib/action";
import { type Block, type BlockRow, type TravelLabelKey, blockDescriber } from "@/modules/schedules/block";
import { countHeads, type Headcount } from "@/modules/schedules/board-rooms";
import { getGroups } from "@/lib/groups";
import type { Supabase as Client } from "@/lib/supabase";
import { getLocations } from "@/modules/schedules/data";
import { missing as uniPlanMissing } from "@/modules/schedules/uni-plan";
import { localDayKey, localToDate, localWeekday } from "@/lib/time";
/** The caller's translator (getI18n().t), or anything that translates the travel labels. */
type Translate = (key: TravelLabelKey) => string;

/**
 * A described Block of one Student, with its times (ISO instants).
 *
 * - now at Facility (the default Block) has no start and no end: nothing else applies.
 * - a next Block starts when the Student moves on; it has no end when it returns to Facility.
 */
export type TimedBlock = {
  studentId: number;
  locationId: number;
  block: Block;
  startsAt: string | null;
  endsAt: string | null;
};

/** A board_*() row. The generated types mark the nullable columns non-null. */
type BoardRow = BlockRow & { student_id: number; starts_at: string | null; ends_at: string | null };

const describer = async (supabase: Client, t: Translate, facilityId?: number) => {
  const [locations, groups] = await Promise.all([
    facilityId === undefined
      ? getLocations(supabase)
      : supabase
          .from("locations")
          .select("*")
          .eq("facility_id", facilityId)
          .order("role", { nullsFirst: false })
          .order("name")
          .then(check)
          .then((r) => r.data),
    facilityId === undefined
      ? getGroups(supabase)
      : supabase
          .from("groups")
          .select("id, public_id, name, color, kind")
          .eq("facility_id", facilityId)
          .order("name")
          .then(check)
          .then((r) =>
            r.data.map((g) => ({
              id: g.id,
              publicId: g.public_id,
              name: g.name,
              color: g.color,
              kind: g.kind as "group" | "club",
            })),
          ),
  ]);
  return blockDescriber({ locations, groups, t });
};

/**
 * One board_*() function's rows at `at` (only `studentId`'s, when given), with the describer for
 * them, read in parallel.
 */
async function read(
  supabase: Client,
  t: Translate,
  fn: "board_at" | "board_next" | "board_week",
  at: Date,
  studentId: number | undefined,
  facilityId?: number,
) {
  let query =
    facilityId !== undefined && fn === "board_at"
      ? supabase.rpc("board_at_for_facility", { p_facility_id: facilityId, p_at: at.toISOString() })
      : supabase.rpc(fn, { p_at: at.toISOString() });
  if (studentId !== undefined) query = query.eq("student_id", studentId);
  const [{ data }, describe] = await Promise.all([query.then(check), describer(supabase, t, facilityId)]);
  return [data as BoardRow[], describe] as const;
}

/** Postgres' timestamptz text as `Date.toISOString()` gives it, so times compare as strings. */
function toIso<S extends string | null>(value: S): S {
  return (value === null ? null : new Date(value).toISOString()) as S;
}

/**
 * The Block each active Student is in at `at`, keyed by Student id. For one Student: its Block,
 * or null when the Student isn't on the board (or not readable).
 */
export function now(supabase: Client, t: Translate, at: Date): Promise<Map<number, TimedBlock>>;
export function now(supabase: Client, t: Translate, at: Date, studentId: number): Promise<TimedBlock | null>;
export function now(
  supabase: Client,
  t: Translate,
  at: Date,
  studentId: undefined,
  facilityId: number,
): Promise<Map<number, TimedBlock>>;
export async function now(supabase: Client, t: Translate, at: Date, studentId?: number, facilityId?: number) {
  const [data, describe] = await read(supabase, t, "board_at", at, studentId, facilityId);
  const byStudent = new Map<number, TimedBlock>();
  for (const row of data as BoardRow[]) {
    const block = describe(row);
    const atFacility = block.source === "default";
    byStudent.set(row.student_id, timed(row, block, atFacility ? null : row.starts_at, atFacility ? null : row.ends_at));
  }
  return scoped(byStudent, studentId, null);
}

/**
 * Coming up next: the Block each active Student moves on to after `at` (up to the end of the next
 * facility-local day), starting when they move on, keyed by Student id. A Student whose Block
 * doesn't change in that window has no entry. For one Student: its next Block, or null (also when
 * the Student isn't on the board, or not readable).
 */
export function next(supabase: Client, t: Translate, at: Date): Promise<Map<number, TimedBlock & { startsAt: string }>>;
export function next(supabase: Client, t: Translate, at: Date, studentId: number): Promise<(TimedBlock & { startsAt: string }) | null>;
export async function next(supabase: Client, t: Translate, at: Date, studentId?: number) {
  const [data, describe] = await read(supabase, t, "board_next", at, studentId);
  const byStudent = new Map<number, TimedBlock & { startsAt: string }>();
  for (const row of data as (BoardRow & { change_at: string })[]) {
    const block = describe(row);
    byStudent.set(row.student_id, timed(row, block, row.change_at, block.source === "default" ? null : row.ends_at));
  }
  return scoped(byStudent, studentId, null);
}

/** Every Student's answer, keyed by id; for one Student, its answer or `none`. */
function scoped<T, N>(byStudent: Map<number, T>, studentId: number | undefined, none: N): Map<number, T> | T | N {
  return studentId === undefined ? byStudent : (byStudent.get(studentId) ?? none);
}

/** A Block in a week: it always has both times. */
export type WeekBlock = TimedBlock & { startsAt: string; endsAt: string };

/** One facility-local day of a week, starting at facility-local midnight. */
export type WeekDay = {
  /** Facility-local date, "YYYY-MM-DD". */
  date: string;
  /** Facility-local midnight, as an instant. */
  startsAt: string;
  /** The Student's Blocks that day, in time order. */
  blocks: WeekBlock[];
};

/**
 * The facility-local week (Monday to Sunday) containing `at`, as seven days with each active
 * Student's Blocks, keyed by Student id. board_week() splits Blocks at facility-local midnight, so
 * no Block spans two days. For one Student: its seven days, empty when the Student isn't on the
 * board (or not readable).
 */
export function week(supabase: Client, t: Translate, at: Date): Promise<Map<number, WeekDay[]>>;
export function week(supabase: Client, t: Translate, at: Date, studentId: number): Promise<WeekDay[]>;
export async function week(supabase: Client, t: Translate, at: Date, studentId?: number) {
  const { days, byStudent } = await weeks(supabase, t, at, studentId);
  return scoped(byStudent, studentId, days());
}

/**
 * The day narrowing of `week`: each active Student's Blocks on the facility-local day containing
 * `at`, in time order, keyed by Student id. For one Student: its Blocks that day, none when the
 * Student isn't on the board (or not readable).
 */
export function day(supabase: Client, t: Translate, at: Date): Promise<Map<number, WeekBlock[]>>;
export function day(supabase: Client, t: Translate, at: Date, studentId: number): Promise<WeekBlock[]>;
export async function day(supabase: Client, t: Translate, at: Date, studentId?: number) {
  const { byStudent } = await weeks(supabase, t, at, studentId);
  const date = localDayKey(at);
  const onDay = new Map([...byStudent].map(([id, days]) => [id, days.find((d) => d.date === date)!.blocks]));
  return scoped(onDay, studentId, []);
}

/**
 * How many active Students the board places in the Facility, at Uni and elsewhere at `at`, as its
 * rooms count them (no Group filter): those at the Facility by default only because they have no
 * Uni plan are counted apart, not as Facility.
 */
export async function headcount(supabase: Client, t: Translate, at: Date): Promise<Headcount> {
  const [byStudent, locations, noUniPlan] = await Promise.all([now(supabase, t, at), getLocations(supabase), uniPlanMissing(supabase, at)]);
  return countHeads({
    locations,
    students: [...byStudent.values()].map((block) => ({
      locationId: block.locationId,
      byDefault: block.block.source === "default",
      uniPlanMissing: noUniPlan.has(block.studentId),
    })),
  });
}

/** A Location as screens outside Schedules name it. */
export type Location = { id: number; name: string; color: string | null };

/**
 * Every Location a Block can be at (a TimedBlock's `locationId`): the Facility, then Uni, then
 * the others by name.
 */
export async function locations(supabase: Client, facilityId?: number): Promise<Location[]> {
  const rows =
    facilityId === undefined
      ? await getLocations(supabase)
      : check(
          await supabase
            .from("locations")
            .select("*")
            .eq("facility_id", facilityId)
            .order("role", { nullsFirst: false })
            .order("name"),
        ).data;
  return rows.map(({ id, name, color }) => ({ id, name, color }));
}

async function weeks(supabase: Client, t: Translate, at: Date, studentId: number | undefined) {
  const [data, describe] = await read(supabase, t, "board_week", at, studentId);
  const template = weekDays(at);
  const days = () => template.map((d): WeekDay => ({ ...d, blocks: [] }));
  const byStudent = new Map<number, WeekDay[]>();
  const byDate = new Map<number, Map<string, WeekDay>>();
  // board_week() orders by Student, then start: one Student's rows are in time order.
  for (const row of data as (BoardRow & { starts_at: string; ends_at: string })[]) {
    let dates = byDate.get(row.student_id);
    if (!dates) {
      const own = days();
      byStudent.set(row.student_id, own);
      byDate.set(row.student_id, (dates = new Map(own.map((d) => [d.date, d]))));
    }
    dates.get(localDayKey(row.starts_at))?.blocks.push(timed(row, describe(row), row.starts_at, row.ends_at));
  }
  return { days, byStudent };
}

/** The seven facility-local days, Monday to Sunday, of the week containing `at`, without Blocks. */
function weekDays(at: Date): WeekDay[] {
  const [y, m, d] = localDayKey(at).split("-").map(Number);
  const monday = Date.UTC(y, m - 1, d - (localWeekday(at) - 1));
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday + i * 86_400_000).toISOString().slice(0, 10);
    return { date, startsAt: localToDate(`${date}T00:00`).toISOString(), blocks: [] };
  });
}

function timed<S extends string | null, E extends string | null>(row: BoardRow, block: Block, startsAt: S, endsAt: E) {
  return {
    studentId: row.student_id,
    locationId: row.location_id,
    block,
    startsAt: toIso(startsAt),
    endsAt: toIso(endsAt),
  };
}
