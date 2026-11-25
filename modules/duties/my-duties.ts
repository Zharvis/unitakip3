// Server-only Student My duties DAL (Spec #134, Ticket #138).
//
// Calls the narrow `security definer` RPC `my_duties()`, which resolves the signed-in caller via
// `current_student_id()` and returns only their own active-plan Duties plus active co-assigned
// partners' first/last names without widening RLS on `students` or Duties tables.
import "server-only";
import { check } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import {
  formatPartnerNames,
  parsePartners,
  type DutyPartner,
  type MyDuty,
} from "./my-duties-model";

export { formatPartnerNames, parsePartners, type DutyPartner, type MyDuty };

/**
 * The signed-in active Student account's active Duties in Duty type display order, or an empty
 * array when no active Duty plan exists, the Student has no Duties, or the caller is not a linked
 * active Student account.
 */
export async function myDuties(supabase: Supabase): Promise<MyDuty[]> {
  const { data } = check(await supabase.rpc("my_duties"));
  return (data ?? []).map((row) => ({
    dutyTypeId: Number(row.duty_type_id),
    dutyName: row.duty_name,
    dutyDescription: row.duty_description ?? null,
    dutyPosition: Number(row.duty_position),
    planId: Number(row.plan_id),
    planTitle: row.plan_title ?? null,
    publishedAt: row.published_at ?? null,
    partners: parsePartners(row.partners),
  }));
}
