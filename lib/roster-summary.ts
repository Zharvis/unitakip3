// The Roster's tile on Home (ADR 0011): how many Students are active. The Core's own summary, in
// the shape of a Module's Home summary, which Home renders like one.
import "server-only";
import { check } from "@/lib/action";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase } from "@/lib/supabase";

/** The Roster tile's line for staff: the number of active Students, as the caller's RLS shows them. */
export async function rosterSummary(supabase: Supabase, { t }: Pick<I18n, "t">): Promise<{ line: string }> {
  const { count } = check(
    await supabase.from("students").select("id", { count: "exact", head: true }).eq("is_active", true),
  );
  return { line: t("roster.hub.activeStudents", { count: count ?? 0 }) };
}
