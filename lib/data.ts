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

/** What a student moves on to next (see `board_next()`), ready for display. */
export type NextBlock = {
  /** When the student moves on. */
  at: string;
  /** What they move on to: the entry title, or the location name when there is none. */
  label: string;
  /** Shown separately when it isn't already the label. */
  locationName: string | null;
  locationColor: string | null;
  /** End of the next block (null when they return to the facility). */
  endsAt: string | null;
};

type Locations = { id: number; name: string; color: string | null }[];

/** Each active student's next block after `instant`, keyed by student id. */
export async function getNextBlocks(
  supabase: Client,
  instant: Date,
  /** All locations (or a pending fetch of them, so both queries run in parallel). */
  locations: Locations | Promise<Locations>,
  studentId?: number,
) {
  let query = supabase.rpc("board_next", { p_at: instant.toISOString() });
  if (studentId !== undefined) query = query.eq("student_id", studentId);
  const [{ data }, locs] = await Promise.all([query.then(check), locations]);
  const locationById = new Map(locs.map((l) => [l.id, l]));
  return new Map<number, NextBlock>(
    data.map((n) => {
      const loc = locationById.get(n.location_id);
      const label = n.title ?? loc?.name ?? "";
      return [
        n.student_id,
        {
          at: n.change_at,
          label,
          locationName: loc && loc.name !== label ? loc.name : null,
          locationColor: loc?.color ?? null,
          endsAt: n.source === "default" ? null : n.ends_at,
        },
      ];
    }),
  );
}

/**
 * When each of these Uni plan submissions was withdrawn, by id. A withdrawal has no column of its
 * own, so the time comes from the audit log; ids without a logged withdrawal are left out.
 */
export async function getWithdrawalTimes(supabase: Client, ids: number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const { data } = check(
    await supabase
      .from("audit_log")
      .select("row_id, changed_at")
      .eq("table_name", "uni_plan_submissions")
      .eq("action", "update")
      .eq("new_data->>status", "withdrawn")
      .in("row_id", ids),
  );
  return new Map(data.map((w) => [w.row_id, w.changed_at]));
}
