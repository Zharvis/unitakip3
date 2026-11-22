import "server-only";
import { cache } from "react";
import type { getSupabase } from "@/lib/auth";
import { check } from "@/lib/action";

type Client = Awaited<ReturnType<typeof getSupabase>>;

// The reads below are memoised per request with React's `cache()` (keyed by the client, which
// `getSupabase()` shares within a request): the layout, the page and any module can each read
// them and make one query. Outside a render (Server Actions) every call queries.

export const getSettings = cache(async (supabase: Client) => {
  const { data } = check(
    await supabase.from("app_settings").select("*, active_season:seasons(id, name)").single(),
  );
  return data;
});

export const getLocations = cache(async (supabase: Client) => {
  // Facility, then Uni, then custom locations by name; the board re-sorts in this order in
  // `arrangeRooms` (lib/board-rooms.ts), so keep the two in step.
  const { data } = check(
    await supabase.from("locations").select("*").order("role", { nullsFirst: false }).order("name"),
  );
  return data;
});

/**
 * The Groups and Clubs (one table, told apart by `kind`), by name, as screens label and pick them.
 * RLS scopes it: staff read all, a Student account only its own Group and Clubs.
 */
export const getGroups = cache(async (supabase: Client) => {
  const { data } = check(await supabase.from("groups").select("id, name, color, kind").order("name"));
  return data;
});

/** The Uni system location: where a student is during their Uni plan. */
export async function getUniLocation(supabase: Client) {
  const { data } = check(await supabase.from("locations").select("name, color").eq("role", "uni").single());
  return data;
}

export async function getSeasons(supabase: Client) {
  const { data } = check(await supabase.from("seasons").select("*").order("sort_order").order("name"));
  return data;
}
