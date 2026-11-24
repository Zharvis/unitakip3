// The plan of a Group or Club across Seasons (see docs/CONTEXT.md, "Group plan"): which Seasons
// have one, and starting an empty plan from another Season's.
//
//   import * as groupPlan from "@/modules/schedules/group-plan";
//   const sources = await groupPlan.seasonsWithPlan(supabase, groupId, seasons);
//
// Every function takes the caller's Supabase client and does no role checks: RLS and
// copy_group_plan() decide who may read and copy. Ids may come straight from a client: they are
// checked here.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { check, idArg, throwFor } from "@/lib/action";
import type { Database } from "@/lib/database.types";

type Client = SupabaseClient<Database>;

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

/**
 * Fills the empty plan of a Group or Club for Season `to` with a copy of its plan in Season
 * `from`. All or nothing; the database refuses a target that already has entries and the same
 * Season as source and target (see copy_group_plan).
 */
export async function copy(supabase: Client, groupId: number, from: number, to: number): Promise<void> {
  const { error } = await supabase.rpc("copy_group_plan", { p_group: idArg(groupId), p_from: idArg(from), p_to: idArg(to) });
  throwFor(error, { "55000": "errors.planNotEmpty", "22023": "errors.sameSeason", "23503": "errors.invalidSelection" });
}
