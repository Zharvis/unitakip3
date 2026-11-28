// Schedules' scalar settings (`schedules_settings`, ADR 0004): switching the Active season and
// toggling the manual Holiday mode switch. "Uni plans expected from" lives on `uni-plan.ts`.
//
//   import * as schedulesSettings from "@/modules/schedules/settings";
//   await schedulesSettings.setActiveSeason(supabase, seasonId);
//
// Every function takes the caller's Supabase client and does no role checks: RLS lets only admins
// update `schedules_settings`.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import type { Database } from "@/lib/database.types";

type Client = SupabaseClient<Database>;

/** Sets the facility's Active season, or clears it with `null`. */
export async function setActiveSeason(supabase: Client, seasonId: number | null): Promise<void> {
  const active_season_id = seasonId === null ? null : idArg(seasonId);
  const { data, error } = await supabase
    .from("schedules_settings")
    .update({ active_season_id })
    .eq("id", 1)
    .select("id");
  throwFor(error, { "23503": "errors.invalidSelection" });
  if (!data?.length) throw new UserError("errors.forbidden");
}

/** Turns the manual Holiday mode switch on or off. */
export async function setHolidayMode(supabase: Client, on: boolean): Promise<void> {
  const { data } = check(
    await supabase.from("schedules_settings").update({ holiday_mode: Boolean(on) }).eq("id", 1).select("id"),
  );
  if (!data.length) throw new UserError("errors.forbidden");
}
