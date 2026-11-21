import "server-only";
import type { getSupabase } from "@/lib/auth";
import { check } from "@/lib/action";
import type { Block, DescribeBlock } from "@/lib/block";

type Client = Awaited<ReturnType<typeof getSupabase>>;

export async function getSettings(supabase: Client) {
  const { data } = check(
    await supabase.from("app_settings").select("*, active_season:seasons(id, name)").single(),
  );
  return data;
}

export async function getLocations(supabase: Client) {
  // Facility, then Uni, then custom locations by name; the board re-sorts in this order in
  // `arrangeRooms` (lib/board-rooms.ts), so keep the two in step.
  const { data } = check(
    await supabase.from("locations").select("*").order("role", { nullsFirst: false }).order("name"),
  );
  return data;
}

/** The Uni system location: where a student is during their Uni plan. */
export async function getUniLocation(supabase: Client) {
  const { data } = check(await supabase.from("locations").select("name, color").eq("role", "uni").single());
  return data;
}

export async function getSeasons(supabase: Client) {
  const { data } = check(await supabase.from("seasons").select("*").order("sort_order").order("name"));
  return data;
}

/** What a student moves on to next (see `board_next()`), ready for display. */
export type NextBlock = Block & {
  /** When the student moves on. */
  at: string;
  /** End of the next block (null when they return to the facility). */
  endsAt: string | null;
};

/** Each active student's next block after `instant`, keyed by student id. */
export async function getNextBlocks(
  supabase: Client,
  instant: Date,
  /** Labels the blocks (or a pending one, so the queries run in parallel). */
  describeBlock: DescribeBlock | Promise<DescribeBlock>,
  studentId?: number,
) {
  let query = supabase.rpc("board_next", { p_at: instant.toISOString() });
  if (studentId !== undefined) query = query.eq("student_id", studentId);
  const [{ data }, describe] = await Promise.all([query.then(check), describeBlock]);
  return new Map<number, NextBlock>(
    data.map((n) => {
      const block = describe(n);
      return [n.student_id, { ...block, at: n.change_at, endsAt: block.source === "default" ? null : n.ends_at }];
    }),
  );
}
