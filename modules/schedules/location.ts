// The Location module (see docs/CONTEXT.md, "Location" and "System location"): creating, editing
// and removing Locations. The two system locations (Facility and Uni) can be renamed and
// recoloured, never deleted; custom locations in use by a Group plan or Exception cannot be
// removed.
//
//   import * as location from "@/modules/schedules/location";
//   const id = await location.create(supabase, { name: "Sports hall", color: "#2563eb" });
//
// Every function takes the caller's Supabase client and does no role checks: RLS lets only admins
// change Locations, and `protect_system_locations()` guards system locations in the database.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, idArg, throwFor } from "@/lib/action";
import type { Database } from "@/lib/database.types";

type Client = SupabaseClient<Database>;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const LOCATION_ERRORS = {
  "23505": "errors.exists",
  "23503": "errors.inUse",
  "23514": "errors.nameRequired",
  P0001: "errors.inUse",
} as const;

export type LocationInput = {
  name: string;
  color?: string | null;
};

function parseLocationInput(input: LocationInput): { name: string; color: string | null } {
  const name = input.name.trim();
  if (!name) throw new UserError("errors.nameRequired");
  const color = input.color?.trim() || null;
  if (color !== null && !HEX_COLOR.test(color)) throw new UserError("errors.invalidSelection");
  return { name, color };
}

/** Creates a custom Location and returns its id. */
export async function create(supabase: Client, input: LocationInput): Promise<number> {
  const { name, color } = parseLocationInput(input);
  const { data, error } = await supabase.from("locations").insert({ name, color }).select("id").single();
  throwFor(error, LOCATION_ERRORS);
  return data!.id;
}

/** Updates a Location's name and colour (works for custom and system locations alike). */
export async function update(supabase: Client, id: number, input: LocationInput): Promise<void> {
  const { name, color } = parseLocationInput(input);
  const { data, error } = await supabase.from("locations").update({ name, color }).eq("id", idArg(id)).select("id");
  throwFor(error, LOCATION_ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Removes a custom Location. System locations and Locations still referenced cannot be removed. */
export async function remove(supabase: Client, id: number): Promise<void> {
  const { data, error } = await supabase.from("locations").delete().eq("id", idArg(id)).select("id");
  throwFor(error, LOCATION_ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}
