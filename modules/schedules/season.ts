// The Season module (see docs/CONTEXT.md, "Season"): creating, renaming, ordering and removing Seasons.
//
//   import * as season from "@/modules/schedules/season";
//   const id = await season.create(supabase, { name: "Winter 2027", sortOrder: 1 });
//
// Every function takes the caller's Supabase client and does no role checks: RLS and
// move_season() let only admins change Seasons. Ids and input may come straight from a form: they
// are checked here.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import type { Database } from "@/lib/database.types";

type Client = SupabaseClient<Database>;

const SEASON_ERRORS = {
  "23505": "errors.seasonNameTaken",
  "23514": "errors.nameRequired",
} as const;

const SMALLINT_MIN = -32_768;
const SMALLINT_MAX = 32_767;

function parseSortOrder(value: number | string | undefined): number {
  if (value === undefined || value === "") return 0;
  const n = typeof value === "number" ? value : /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  if (!Number.isInteger(n) || n < SMALLINT_MIN || n > SMALLINT_MAX) {
    throw new UserError("errors.invalidSelection");
  }
  return n;
}

/** Creates a Season and returns its id. */
export async function create(
  supabase: Client,
  input: { name: string; sortOrder?: number | string },
): Promise<number> {
  const name = input.name.trim();
  if (!name) throw new UserError("errors.nameRequired");
  const sort_order = parseSortOrder(input.sortOrder);
  const { data, error } = await supabase.from("seasons").insert({ name, sort_order }).select("id").single();
  throwFor(error, SEASON_ERRORS);
  return data!.id;
}

/** Renames a Season in place. Its plans and its place as Active season stay: they refer to its id. */
export async function rename(supabase: Client, id: number, name: string): Promise<void> {
  name = name.trim();
  if (!name) throw new UserError("errors.nameRequired");
  const { data, error } = await supabase.from("seasons").update({ name }).eq("id", idArg(id)).select("id");
  throwFor(error, SEASON_ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Moves a Season one place up or down in the order that Season tabs and selects follow. */
export async function move(supabase: Client, id: number, up: boolean): Promise<void> {
  const { error } = await supabase.rpc("move_season", { p_season: idArg(id), p_up: up });
  throwFor(error, { "22023": "errors.invalidSelection" });
}

/** Deletes a Season. Its Group and Club plans cascade; Active season clears if it pointed here. */
export async function remove(supabase: Client, id: number): Promise<void> {
  const { data } = check(await supabase.from("seasons").delete().eq("id", idArg(id)).select("id"));
  if (!data.length) throw new UserError("errors.invalidSelection");
}
