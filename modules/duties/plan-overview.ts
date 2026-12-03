// Server-only DAL for the Student Duties page (`/me/duties`).
//
// Calls the narrow `security definer` RPC `duty_plan_overview()`, which resolves the signed-in
// caller via `current_student_id()` and returns every active Duty type on the active Duty plan with
// the names of the active Students on it (the caller flagged), without widening RLS.
import "server-only";
import { check } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import {
  formatAssignees,
  groupOverviewByArea,
  hasOwnDuty,
  parseAssignees,
  type DutyPlanOverview,
  type OverviewDuty,
} from "./plan-overview-model";

export { formatAssignees, hasOwnDuty, type DutyPlanOverview };

/**
 * The active Duty plan as the signed-in active Student account sees it, or `null` when no Duty plan
 * is active or the caller is not a linked active Student account.
 */
export async function dutyPlanOverview(supabase: Supabase): Promise<DutyPlanOverview | null> {
  const { data } = check(await supabase.rpc("duty_plan_overview"));
  const rows = data ?? [];
  if (rows.length === 0) return null;
  const duties: OverviewDuty[] = rows.map((row) => ({
    dutyTypeId: Number(row.duty_type_id),
    dutyName: row.duty_name,
    dutyDescription: row.duty_description ?? null,
    areaId: Number(row.area_id),
    areaName: row.area_name,
    assignees: parseAssignees(row.assignees),
  }));
  return {
    planTitle: rows[0].plan_title ?? null,
    publishedAt: rows[0].published_at ?? null,
    areas: groupOverviewByArea(duties),
  };
}
