// The board-read module: where Students should be, as every screen asks it. It wraps the
// database functions that implement the resolution rule (board_at(), board_next(), see
// docs/CONTEXT.md) and returns described, timed Blocks in one shape, so the screens agree by
// construction.
//
//   import * as board from "@/lib/board";
//   const [now, next] = await Promise.all([board.now(supabase, instant, id), board.next(supabase, instant, id)]);
//
// Every question takes the caller's Supabase client and does no role checks: RLS scopes the rows
// (staff read every Student, a Student account only itself and its own Groups and Clubs). It reads
// locations and Groups itself (memoised per request, lib/data.ts) in parallel with the board
// read, and rejects on a database error.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { check } from "@/lib/action";
import { type Block, type BlockRow, blockDescriber } from "@/lib/block";
import type { Database } from "@/lib/database.types";
import { getGroups, getLocations } from "@/lib/data";

type Client = SupabaseClient<Database>;

/**
 * A described Block of one Student, with its times (ISO instants).
 *
 * - now at Facility (the default Block) has no start and no end: nothing else applies.
 * - a next Block starts when the Student moves on; it has no end when it returns to Facility.
 */
export type TimedBlock = {
  studentId: number;
  locationId: number;
  block: Block;
  startsAt: string | null;
  endsAt: string | null;
};

/** A board_*() row. The generated types mark the nullable columns non-null. */
type BoardRow = BlockRow & { student_id: number; starts_at: string | null; ends_at: string | null };

const describer = async (supabase: Client) => {
  const [locations, groups] = await Promise.all([getLocations(supabase), getGroups(supabase)]);
  return blockDescriber({ locations, groups });
};

const instant = (value: string | null) => (value === null ? null : new Date(value).toISOString());

/** The Block the Student is in at `at`, or null when the Student isn't on the board (or not readable). */
export async function now(supabase: Client, at: Date, studentId: number): Promise<TimedBlock | null> {
  const [{ data }, describe] = await Promise.all([
    supabase.rpc("board_at", { p_at: at.toISOString() }).eq("student_id", studentId).maybeSingle().then(check),
    describer(supabase),
  ]);
  const row = data as BoardRow | null;
  if (!row) return null;
  const block = describe(row);
  const atFacility = block.source === "default";
  return {
    studentId: row.student_id,
    locationId: row.location_id,
    block,
    startsAt: atFacility ? null : instant(row.starts_at),
    endsAt: atFacility ? null : instant(row.ends_at),
  };
}
