// The plan of a Group or Club across Seasons (see docs/CONTEXT.md, "Group plan" and "Club plan"):
// reading, editing, listing Seasons that have one, and starting an empty plan from another Season's.
//
//   import * as groupPlan from "@/modules/schedules/group-plan";
//   const entries = await groupPlan.of(supabase, groupId, seasonId);
//
// Every function takes the caller's Supabase client and does no role checks: RLS and
// copy_group_plan() decide who may read and change Group and Club plans. Ids and entries may come
// straight from a client (Server Action arguments): they are checked here.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { check, idArg, throwFor } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import { type PlanEntry, parsePlanEntries, parsePlanEntry, planEntryFromRow } from "@/modules/schedules/plan-entry";

type Client = SupabaseClient<Database>;

/** Most entries one add may have: the plan editor adds one per ticked weekday. */
const MAX_ADD = 7;

/** A Group or Club plan entry as read: a Plan entry with its row id and Location. */
export type GroupPlanEntry = PlanEntry & {
  id: number;
  location_id: number;
  location: { name: string; color: string | null } | null;
};

// ── Reads ────────────────────────────────────────────────────

/** The Group or Club's plan entries for one Season, in weekday and start-time order, times as "HH:mm". */
export async function of(supabase: Client, groupId: number, seasonId: number): Promise<GroupPlanEntry[]> {
  const { data } = check(
    await supabase
      .from("group_schedule_entries")
      .select("id, weekday, start_time, end_time, title, location_id, location:locations(name, color)")
      .eq("group_id", idArg(groupId))
      .eq("season_id", idArg(seasonId))
      .order("weekday")
      .order("start_time"),
  );
  return data.map((row) => planEntryFromRow(row));
}

/** The given Seasons in which the Group or Club has a plan, in their order, with entry counts. */
export async function seasonsWithPlan<S extends { id: number }>(
  supabase: Client,
  groupId: number,
  seasons: readonly S[],
): Promise<(S & { count: number })[]> {
  const { data } = check(await supabase.from("group_schedule_entries").select("season_id").eq("group_id", idArg(groupId)));
  const counts = new Map<number, number>();
  for (const { season_id } of data) counts.set(season_id, (counts.get(season_id) ?? 0) + 1);
  return seasons.flatMap((s) => (counts.has(s.id) ? [{ ...s, count: counts.get(s.id)! }] : []));
}

// ── Commands ─────────────────────────────────────────────────

/** Adds entries to a Group or Club plan for one Season, at most one per weekday. */
export async function add(
  supabase: Client,
  groupId: number,
  seasonId: number,
  entries: unknown,
  locationId: number | null,
): Promise<void> {
  const owner = { group_id: idArg(groupId), season_id: idArg(seasonId), location_id: idArg(locationId) };
  const rows = parsePlanEntries(entries, { max: MAX_ADD }).map((e) => ({ ...owner, ...e }));
  const { error } = await supabase.from("group_schedule_entries").insert(rows);
  throwFor(error, { "23503": "errors.invalidSelection" });
}

/** Replaces one Group or Club plan entry. */
export async function update(
  supabase: Client,
  entryId: number,
  entry: unknown,
  locationId: number | null,
): Promise<void> {
  const { error } = await supabase
    .from("group_schedule_entries")
    .update({ ...parsePlanEntry(entry), location_id: idArg(locationId) })
    .eq("id", idArg(entryId));
  throwFor(error, { "23503": "errors.invalidSelection" });
}

/** Deletes one Group or Club plan entry. */
export async function remove(supabase: Client, entryId: number): Promise<void> {
  check(await supabase.from("group_schedule_entries").delete().eq("id", idArg(entryId)));
}

/**
 * Fills the empty plan of a Group or Club for Season `to` with a copy of its plan in Season
 * `from`. All or nothing; the database refuses a target that already has entries and the same
 * Season as source and target (see copy_group_plan).
 */
export async function copy(supabase: Client, groupId: number, from: number, to: number): Promise<void> {
  const { error } = await supabase.rpc("copy_group_plan", { p_group: idArg(groupId), p_from: idArg(from), p_to: idArg(to) });
  throwFor(error, { "55000": "errors.planNotEmpty", "22023": "errors.sameSeason", "23503": "errors.invalidSelection" });
}
