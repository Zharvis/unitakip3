// Working on (docs/CONTEXT.md): who has a Roll call open on screen right now. A Roll call page's
// poll records the caller (`record`) and reads the others (`read`); the read takes many Roll calls
// at once, for lists that name who is Working on each.
//
//   import * as workingOn from "@/modules/attendance/working-on";
//   await workingOn.record(supabase, rollCall.id);
//   const byRollCall = await workingOn.read(supabase, [rollCall.id]);
import "server-only";
import { check } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import type { WorkingOn } from "./working-on-names";

/**
 * Records the caller as Working on Roll call `rollCallId` now. Does nothing for one the caller
 * may not read.
 */
export async function record(supabase: Supabase, rollCallId: number): Promise<void> {
  check(await supabase.rpc("record_roll_call_working_on", { p_roll_call_id: rollCallId }));
}

/**
 * For each of `rollCallIds` the caller may read, the others Working on it (seen within the last
 * 30 seconds), never the caller. A Roll call nobody else is Working on has no entry. Unordered:
 * screens order the names (`namesWorkingOn` in ./working-on-names.ts).
 */
export async function read(supabase: Supabase, rollCallIds: readonly number[]): Promise<Map<number, WorkingOn[]>> {
  const byRollCall = new Map<number, WorkingOn[]>();
  if (rollCallIds.length === 0) return byRollCall;
  const { data } = check(await supabase.rpc("roll_calls_working_on", { p_roll_call_ids: [...rollCallIds] }));
  for (const row of data) {
    const people = byRollCall.get(row.roll_call_id) ?? [];
    people.push({ userId: row.user_id, name: row.full_name });
    byRollCall.set(row.roll_call_id, people);
  }
  return byRollCall;
}
