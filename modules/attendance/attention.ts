// Attendance's open Roll calls, for staff Home's needs-attention row and the count badge on Roll
// calls in the navigation (the registry derives both from `attention`).
import "server-only";
import { check } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import type { ModuleEntry } from "@/modules/registry";

async function openCount(supabase: Supabase): Promise<number> {
  const { count } = check(await supabase.from("roll_calls").select("id", { count: "exact", head: true }).eq("status", "open"));
  return count ?? 0;
}

/** The open Roll calls: how many, with a link to Roll calls; nothing while none is open. */
export const attention: NonNullable<ModuleEntry["attention"]> = async (supabase, { t }) => {
  const n = await openCount(supabase);
  return n ? [{ id: "openRollCalls", label: t("attendance.hub.open", { count: n }), href: "/attendance", count: n }] : [];
};
