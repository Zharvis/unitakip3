import "server-only";
import { cache } from "react";
import { check } from "@/lib/action";
import type { Supabase as Client } from "@/lib/supabase";

// Schedules' settings and Locations. Like the Core's reads (lib/groups.ts) they are memoised per
// request with React's `cache()`, keyed by the client `getSupabase()` shares within a request;
// outside a render (Server Actions) every call queries.

export const getSettings = cache(async (supabase: Client) => {
  const { data } = check(await supabase.from("schedules_settings").select("*").single());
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
