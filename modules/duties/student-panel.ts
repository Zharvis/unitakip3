// Server-only DAL for Duties' Student panel (ADR 0011; Spec #204, Ticket #213): one Student's
// Duties on the active Duty plan, as staff see them on the Student page.
//
// Reads the Duties tables directly under the staff read policies. The Student account's own view
// (`student-duties.ts`) goes through an RPC that resolves the caller, so it cannot serve this.
import "server-only";
import { check } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { dutyTypes } from "./duty-types";
import type { DutyType } from "./duty-types-validation";

export type StudentDuties = {
  /** The active Duty plan. */
  plan: { id: number; title: string | null; publishedAt: string | null };
  /** The Student's Duties on it, in canonical Duty order (Duty area, then Duty type). */
  duties: DutyType[];
};

/**
 * The Duties of Student `studentId` on the active Duty plan, or null when no Duty plan is active.
 * A draft's assignments and those of archived Duty plans are left out.
 */
export async function studentDuties(supabase: Supabase, studentId: number): Promise<StudentDuties | null> {
  const { data: plan } = check(
    await supabase.from("duty_plans").select("id, title, published_at").eq("status", "active").maybeSingle(),
  );
  if (!plan) return null;

  const [{ data: assignments }, catalog] = await Promise.all([
    supabase
      .from("duty_assignments")
      .select("duty_type_id")
      .eq("duty_plan_id", plan.id)
      .eq("student_id", studentId)
      .then(check),
    dutyTypes(supabase),
  ]);
  const assigned = new Set(assignments.map((a) => a.duty_type_id));

  return {
    plan: { id: plan.id, title: plan.title, publishedAt: plan.published_at },
    // Retiring a Duty type clears its assignments from the active Duty plan; a row that outlived
    // that is still not a Duty anyone holds.
    duties: catalog.filter((d) => assigned.has(d.id) && d.retiredAt === null),
  };
}
