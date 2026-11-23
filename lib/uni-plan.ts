// The Uni plan module (see docs/CONTEXT.md): a Student's weekly university timetable, where it
// puts them (the Uni location) and whether it is paused (step 2 of the resolution rule).
//
//   import * as uniPlan from "@/lib/uni-plan";
//   const plan = await uniPlan.of(supabase, studentId); // null: no such Student, or not readable
//
// Every function takes the caller's Supabase client and does no role checks: RLS scopes the rows
// (staff read and edit every Uni plan, a Student account only reads its own). Commands check
// their input, so Server Actions only check the role, read the form and call one command.
// Confirming a Uni plan submission replaces the plan in SQL (lib/uni-plan-submission.ts).
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { throwFor } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import { getLocations, getSettings } from "@/lib/data";
import { type PlanEntry, planEntryFromRow } from "@/lib/plan-entry";

type Client = SupabaseClient<Database>;
type Location = Database["public"]["Tables"]["locations"]["Row"];

/** A Uni plan entry as read: a Plan entry with its row id. */
export type UniPlanEntry = PlanEntry & { id: number };

export type UniPlan = {
  /** By weekday, then start time; times as "HH:mm". */
  entries: UniPlanEntry[];
  /** The Uni system location: where the Student is during every entry. */
  location: Location;
  /**
   * Why the plan is paused, if it is: holiday mode (for everyone) wins over the Student's own
   * outside-paused switch. A paused plan puts the Student nowhere.
   */
  paused: "holiday" | "outside" | null;
  /** The Student's outside-paused switch, whatever holiday mode says. */
  outsidePaused: boolean;
};

// ── Queries ──────────────────────────────────────────────────

/** The Student's Uni plan, or null when there is no such Student or the caller can't read it. */
export async function of(supabase: Client, studentId: number): Promise<UniPlan | null> {
  const [{ data: student, error }, settings, locations] = await Promise.all([
    supabase
      .from("students")
      .select("outside_paused, student_schedule_entries(id, weekday, start_time, end_time, title)")
      .eq("id", studentId)
      .order("weekday", { referencedTable: "student_schedule_entries" })
      .order("start_time", { referencedTable: "student_schedule_entries" })
      .maybeSingle(),
    getSettings(supabase),
    getLocations(supabase),
  ]);
  // Not check(): that would type a missing Student as present.
  throwFor(error, {});
  if (!student) return null;
  const location = locations.find((l) => l.role === "uni");
  if (!location) throw new Error("The Uni location is missing.");
  return {
    entries: student.student_schedule_entries.map(planEntryFromRow),
    location,
    paused: settings.holiday_mode ? "holiday" : student.outside_paused ? "outside" : null,
    outsidePaused: student.outside_paused,
  };
}
