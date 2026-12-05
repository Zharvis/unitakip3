// Schedules' Student badges (its registry entry's studentBadges): what the Students list shows
// next to a Student's name about their Uni plan.
import "server-only";
import type { I18n } from "@/lib/i18n/core";
import { check } from "@/lib/action";
import type { Supabase as Client } from "@/lib/supabase";
import type { StudentBadge } from "@/modules/registry";

/**
 * The badges of the given Students: "New plan" while a Uni plan submission of theirs waits for
 * review, and "plan paused" while their Uni plan is paused. Students with neither are left out.
 */
export async function studentBadges(
  supabase: Client,
  { t }: I18n,
  studentIds: readonly number[],
): Promise<Map<number, StudentBadge[]>> {
  // Both are few facility-wide, so they are read whole and narrowed here: a long list of ids
  // never has to fit into a request.
  const [{ data: pending }, { data: paused }] = await Promise.all([
    supabase.from("uni_plan_submissions").select("student_id").eq("status", "pending").then(check),
    supabase.from("students").select("id").eq("outside_paused", true).then(check),
  ]);
  const hasPending = new Set(pending.map((s) => s.student_id));
  const isPaused = new Set(paused.map((s) => s.id));

  const badges = new Map<number, StudentBadge[]>();
  for (const id of studentIds) {
    const own: StudentBadge[] = [];
    if (hasPending.has(id)) own.push({ label: t("students.pending.badge"), tone: "warn" });
    if (isPaused.has(id)) own.push({ label: t("students.planPaused"), tone: "warn" });
    if (own.length > 0) badges.set(id, own);
  }
  return badges;
}
