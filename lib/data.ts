import "server-only";
import type { getSupabase } from "@/lib/auth";
import { check } from "@/lib/action";

type Client = Awaited<ReturnType<typeof getSupabase>>;

export async function getSettings(supabase: Client) {
  const { data } = check(
    await supabase.from("app_settings").select("*, active_season:seasons(id, name)").single(),
  );
  return data;
}

export async function getLocations(supabase: Client) {
  const { data } = check(
    await supabase.from("locations").select("*").order("role", { nullsFirst: false }).order("kind").order("name"),
  );
  return data;
}

export async function getSeasons(supabase: Client) {
  const { data } = check(await supabase.from("seasons").select("*").order("sort_order").order("name"));
  return data;
}
