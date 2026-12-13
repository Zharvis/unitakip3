// Attendance's count in the navigation (guideCounts) and on staff Home's needs-attention row (attention):
// how many Roll calls are open.
import "server-only";
import { check } from "@/lib/action";
import type { GuideCounts } from "@/lib/module-manifest";
import type { Supabase } from "@/lib/supabase";
import type { ModuleEntry } from "@/modules/registry";
async function openCount(supabase: Supabase): Promise<number> {
  const { count } = check(await supabase.from("roll_calls").select("id", { count: "exact", head: true }).eq("status", "open"));
  return count ?? 0;
}

/** The guide's count on Roll calls: how many are open, only when there is one. */
export const guideCounts: NonNullable<ModuleEntry["guideCounts"]> = async (supabase, { t }): Promise<GuideCounts> => {
  const n = await openCount(supabase);
  return n ? { "/attendance": { n, label: t("attendance.hub.open", { count: n }) } } : {};
};

/** The needs-attention row's open Roll calls: how many, with a link to Roll calls. */
export const attention: NonNullable<ModuleEntry["attention"]> = async (supabase, { t }) => {
  const n = await openCount(supabase);
  return [{ id: "openRollCalls", label: t("attendance.hub.open", { count: n }), href: "/attendance", count: n }];
};
