// The Season module (see docs/CONTEXT.md, "Season"): renaming Seasons and their order.
//
//   import * as season from "@/modules/schedules/season";
//   await season.rename(supabase, id, "Winter 2027");
//
// Every function takes the caller's Supabase client and does no role checks: RLS and
// move_season() let only admins change Seasons. Ids may come straight from a form: they are
// checked here.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, idArg, throwFor } from "@/lib/action";
import type { Database } from "@/lib/database.types";

type Client = SupabaseClient<Database>;

/** Renames a Season in place. Its plans and its place as Active season stay: they refer to its id. */
export async function rename(supabase: Client, id: number, name: string): Promise<void> {
  name = name.trim();
  if (!name) throw new UserError("errors.nameRequired");
  const { data, error } = await supabase.from("seasons").update({ name }).eq("id", idArg(id)).select("id");
  throwFor(error, { "23505": "errors.seasonNameTaken", "23514": "errors.nameRequired" });
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Moves a Season one place up or down in the order that Season tabs and selects follow. */
export async function move(supabase: Client, id: number, up: boolean): Promise<void> {
  const { error } = await supabase.rpc("move_season", { p_season: idArg(id), p_up: up });
  throwFor(error, { "22023": "errors.invalidSelection" });
}
