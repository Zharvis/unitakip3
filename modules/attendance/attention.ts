// Attendance's open Roll calls, for staff Home's needs-attention row and the count badge on Roll
// calls in the navigation (the registry derives both from `attention`).
import "server-only";
import { check } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import type { ModuleEntry } from "@/modules/registry";
import { namesWorkingOn } from "./working-on-names";
import * as workingOn from "./working-on";

/**
 * The open Roll calls' ids. Few at a time: they get saved. Not `rollCalls.open()`: the attention
 * items are read for the navigation's badge on every staff page, and open() reads them from
 * roll_call_summaries, which counts each Roll call's marks and looks up its starter, none of which
 * the count and the names need.
 */
async function openIds(supabase: Supabase): Promise<number[]> {
  const { data } = check(await supabase.from("roll_calls").select("id").eq("status", "open"));
  return data.map((rc) => rc.id);
}

/**
 * The open Roll calls: how many, then who else is Working on any of them (each once), with a link
 * to Roll calls; nothing while none is open.
 */
export const attention: NonNullable<ModuleEntry["attention"]> = async (supabase, { t, f }) => {
  const ids = await openIds(supabase);
  const n = ids.length;
  if (!n) return [];
  const names = namesWorkingOn([...(await workingOn.read(supabase, ids)).values()].flat(), f.compare);
  const open = t("attendance.hub.open", { count: n });
  const label = names.length ? `${open} · ${t("attendance.overview.workingOn", { names: String(f.list(names)) })}` : open;
  return [{ id: "openRollCalls", label, href: "/attendance", count: n }];
};
