import "server-only";
import { cache } from "react";
import type { getSupabase } from "@/lib/auth";
import { check } from "@/lib/action";

type Client = Awaited<ReturnType<typeof getSupabase>>;

// The reads below are memoised per request with React's `cache()` (keyed by the client, which
// `getSupabase()` shares within a request): the layout, the page and any module can each read
// them and make one query. Outside a render (Server Actions) every call queries. Schedules' own
// reads (settings, Locations, Seasons) are in modules/schedules/data.ts.

/**
 * The Groups and Clubs (one table, told apart by `kind`), by name, as screens label and pick them.
 * RLS scopes it: staff read all, a Student account only its own Group and Clubs.
 */
export const getGroups = cache(async (supabase: Client) => {
  const { data } = check(await supabase.from("groups").select("id, name, color, kind").order("name"));
  return data;
});
