// Schedules' scalar settings (`schedules_settings`, ADR 0004): toggling the manual Holiday mode
// switch. "Uni plans expected from" lives on `uni-plan.ts`.
//
//   import * as schedulesSettings from "@/modules/schedules/settings";
//   await schedulesSettings.setHolidayMode(supabase, true);
//
// Every function takes the caller's Supabase client and does no role checks: RLS lets only admins
// update `schedules_settings`.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, check } from "@/lib/action";
import type { Database } from "@/lib/database.types";

type Client = SupabaseClient<Database>;

/** Turns the manual Holiday mode switch on or off. */
export async function setHolidayMode(supabase: Client, on: boolean): Promise<void> {
  const { data } = check(
    await supabase
      .from("schedules_settings")
      .update({ holiday_mode: Boolean(on) })
      .gt("facility_id", 0)
      .select("facility_id"),
  );
  if (!data.length) throw new UserError("errors.forbidden");
}
