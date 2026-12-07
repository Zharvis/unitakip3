// Server-only Core Cycles data layer (see docs/CONTEXT.md, "Cycle"):
// reads (list and current Cycle for a facility-local day) and admin writes (add, update, remove)
// through the caller's RLS-scoped Supabase client.
//
// Database constraint violations are mapped to localized UserErrors:
//   23514 (cycles_ends_after_start) -> errors.cycleOrder
//   23P01 (cycles_no_overlap)       -> errors.cycleOverlap
//   42501 (insufficient_privilege)  -> errors.forbidden
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import { type Cycle, type CycleRange, cycleFromForm, validateCycleRange } from "@/lib/cycles";
import type { Supabase } from "@/lib/supabase";
import { isDayKey, localDayKey } from "@/lib/time";

type CycleRow = { id: number; first_day: string; last_day: string };

const CYCLE_COLUMNS = "id, first_day, last_day";

const CYCLE_WRITE_ERRORS = {
  "23514": "errors.cycleOrder",
  "23P01": "errors.cycleOverlap",
} as const satisfies Record<string, UserError["key"]>;

function toCycle(row: CycleRow): Cycle {
  return { id: row.id, firstDay: row.first_day, lastDay: row.last_day };
}

function toRow(input: FormData | CycleRange): { first_day: string; last_day: string } {
  return input instanceof FormData ? cycleFromForm(input) : validateCycleRange(input.firstDay, input.lastDay);
}

/** Lists all Cycles visible to the caller in ascending chronological order (`first_day asc`). */
export async function list(supabase: Supabase): Promise<Cycle[]> {
  const { data } = check(
    await supabase.from("cycles").select(CYCLE_COLUMNS).order("first_day").order("id"),
  );
  return data.map(toCycle);
}

/**
 * Returns the Cycle covering `day` ("YYYY-MM-DD" in Europe/Berlin facility time, defaulting to
 * today), or `null` when no Cycle covers that day (or the caller cannot read Cycles).
 */
export async function currentForDay(supabase: Supabase, day: string = localDayKey(new Date())): Promise<Cycle | null> {
  if (!isDayKey(day)) throw new UserError("errors.invalidDate");
  const { data } = check(
    await supabase.from("cycles").select(CYCLE_COLUMNS).lte("first_day", day).gte("last_day", day).maybeSingle(),
  );
  return data ? toCycle(data) : null;
}

/** Creates a new Cycle from form data or a `{ firstDay, lastDay }` range. Admin-only under RLS. */
export async function add(supabase: Supabase, input: FormData | CycleRange): Promise<Cycle> {
  const { data, error } = await supabase.from("cycles").insert(toRow(input)).select(CYCLE_COLUMNS).single();
  throwFor(error, CYCLE_WRITE_ERRORS);
  return toCycle(data!);
}

/** Updates an existing Cycle in place. Admin-only under RLS; throws `errors.cycleGone` otherwise. */
export async function update(supabase: Supabase, id: number, input: FormData | CycleRange): Promise<Cycle> {
  const validId = idArg(id);
  const { data, error } = await supabase
    .from("cycles")
    .update(toRow(input))
    .eq("id", validId)
    .select(CYCLE_COLUMNS)
    .maybeSingle();
  throwFor(error, CYCLE_WRITE_ERRORS);
  if (!data) throw new UserError("errors.cycleGone");
  return toCycle(data);
}

/** Deletes a Cycle by id. Admin-only under RLS; throws `errors.cycleGone` otherwise. */
export async function remove(supabase: Supabase, id: number): Promise<void> {
  const validId = idArg(id);
  const { data } = check(await supabase.from("cycles").delete().eq("id", validId).select("id").maybeSingle());
  if (!data) throw new UserError("errors.cycleGone");
}
