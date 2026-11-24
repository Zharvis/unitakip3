import "server-only";
import { cache } from "react";
import type { getSupabase } from "@/lib/auth";
import { check } from "@/lib/action";

type Client = Awaited<ReturnType<typeof getSupabase>>;

// Schedules' settings, Locations and Seasons. Like the Core's reads (lib/data.ts) they are
// memoised per request with React's `cache()`, keyed by the client `getSupabase()` shares within a
// request; outside a render (Server Actions) every call queries.

export const getSettings = cache(async (supabase: Client) => {
  const { data } = check(
    await supabase.from("schedules_settings").select("*, active_season:seasons(id, name)").single(),
  );
  return data;
});

export const getLocations = cache(async (supabase: Client) => {
  // Facility, then Uni, then custom locations by name; the board re-sorts in this order in
  // `arrangeRooms` (modules/schedules/board-rooms.ts), so keep the two in step.
  const { data } = check(
    await supabase.from("locations").select("*").order("role", { nullsFirst: false }).order("name"),
  );
  return data;
});

export async function getSeasons(supabase: Client) {
  const { data } = check(await supabase.from("seasons").select("*").order("sort_order").order("name"));
  return data;
}
