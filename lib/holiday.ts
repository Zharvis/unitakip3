// The Holiday module (see docs/CONTEXT.md, "Holiday mode" and "Holiday period"): whether Holiday
// mode is in effect at an instant and why, and the Holiday periods admins enter.
//
//   import * as holiday from "@/lib/holiday";
//   const mode = await holiday.at(supabase, instant); // null: not in effect
//
// Every function takes the caller's Supabase client and does no role checks: RLS lets staff and
// Student accounts read periods and only admins write them. The rule itself lives in the
// database (holiday_at(), used by board_at()), so the board and these reads always agree.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { check, idArg } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import { type HolidayMode, type HolidayPeriod, holidayModeFromRow, holidayPeriodFromForm } from "@/lib/holiday-period";

type Client = SupabaseClient<Database>;

/** Whether Holiday mode is in effect at `instant` (default: now), and why. */
export async function at(supabase: Client, instant: Date = new Date()): Promise<HolidayMode> {
  const { data } = check(await supabase.rpc("holiday_at", { p_at: instant.toISOString() }));
  // The generated types call every column non-null; the period columns are null outside a period.
  const row = data[0] as
    | { manual: boolean; period_id: number | null; period_name: string | null; first_day: string | null; last_day: string | null }
    | undefined;
  return row ? holidayModeFromRow(row) : null;
}

/** Every Holiday period, by first day. */
export async function list(supabase: Client): Promise<HolidayPeriod[]> {
  const { data } = check(
    await supabase.from("holiday_periods").select("id, first_day, last_day, name").order("first_day").order("id"),
  );
  return data.map((p) => ({ id: p.id, firstDay: p.first_day, lastDay: p.last_day, name: p.name }));
}

/** Adds a period from the add form. */
export async function add(supabase: Client, form: FormData): Promise<void> {
  check(await supabase.from("holiday_periods").insert(holidayPeriodFromForm(form)));
}

/** Replaces a period's days and name from the edit form. */
export async function update(supabase: Client, id: number, form: FormData): Promise<void> {
  check(await supabase.from("holiday_periods").update(holidayPeriodFromForm(form)).eq("id", idArg(id)));
}

export async function remove(supabase: Client, id: number): Promise<void> {
  check(await supabase.from("holiday_periods").delete().eq("id", idArg(id)));
}
