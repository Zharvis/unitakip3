// The active weekly plan of a Group or Club (see docs/CONTEXT.md, "Group plan" and "Club plan"):
// reading and editing active Plan entries directly.
//
//   import * as groupPlan from "@/modules/schedules/group-plan";
//   const entries = await groupPlan.of(supabase, groupId);
//
// Every function takes the caller's Supabase client and does no role checks: RLS decides who may
// read and change Group and Club plans. Ids and entries may come straight from a client (Server
// Action arguments): they are checked here.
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

/** The Group or Club's active plan entries, in weekday and start-time order, times as "HH:mm". */
export async function of(supabase: Client, groupId: number): Promise<GroupPlanEntry[]> {
  const { data } = check(
    await supabase
      .from("group_schedule_entries")
      .select("id, weekday, start_time, end_time, title, location_id, location:locations(name, color)")
      .eq("group_id", idArg(groupId))
      .order("weekday")
      .order("start_time"),
  );
  return data.map((row) => planEntryFromRow(row));
}

// ── Commands ─────────────────────────────────────────────────

/** Adds entries to a Group or Club's active plan, at most one per weekday. */
export async function add(
  supabase: Client,
  groupId: number,
  entries: unknown,
  locationId: number | null,
): Promise<void> {
  const owner = { group_id: idArg(groupId), location_id: idArg(locationId) };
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
