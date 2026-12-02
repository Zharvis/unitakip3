// Attendance's tile on Home and its count in the guide. Staff's tile names the open Roll calls
// with a link into each, or, when none is open, the latest saved one with its counts per mark;
// either way it links to starting a new one. A Roll call taker's (ADR 0008) names the open Roll
// calls only, the ones they can read. Any other Student account gets no tile (a null summary; RLS
// shows it no Roll call anyway). It never asks for attention. The guide's count is staff's.
import "server-only";
import { check } from "@/lib/action";
import { canTakeRollCalls, hasAppAccess } from "@/lib/access";
import type { GuideCounts } from "@/lib/module-manifest";
import { localDayKey } from "@/lib/time";
import type { HubLink, HubSummary, ModuleEntry } from "@/modules/registry";
import * as lists from "./lists";
import { SUMMARY_COLUMNS, summaryFromRow, type Summary } from "./roll-calls";

export const hubSummary: ModuleEntry["hubSummary"] = async (supabase, { t, f }, viewer): Promise<HubSummary> => {
  if (!canTakeRollCalls(viewer)) return null;
  // Starting a Roll call is staff's for now.
  const startNew: HubLink[] = hasAppAccess(viewer.role) ? [{ label: t("attendance.overview.new"), href: "/attendance/new" }] : [];

  const { data: open } = check(
    await supabase
      .from("roll_call_summaries")
      .select(SUMMARY_COLUMNS)
      .eq("status", "open")
      .order("started_at", { ascending: false })
      .order("id", { ascending: false }),
  );
  if (open.length > 0) {
    const today = localDayKey(new Date());
    return {
      line: t("attendance.hub.open", { count: open.length }),
      links: [
        ...open.map(summaryFromRow).map((rc) => ({
          label: t("attendance.hub.continue", {
            title: rc.title ?? t("attendance.untitled"),
            when: localDayKey(rc.startedAt) === today ? f.time(rc.startedAt) : f.dateTime(rc.startedAt),
          }),
          href: `/attendance/${rc.id}`,
        })),
        ...startNew,
      ],
    };
  }
  if (!hasAppAccess(viewer.role)) return { line: t("attendance.hub.noneOpen"), links: [] };

  const [{ data: saved }, marks] = await Promise.all([
    supabase
      .from("roll_call_summaries")
      .select(SUMMARY_COLUMNS)
      .eq("status", "saved")
      .order("saved_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .then(check),
    lists.marks(supabase),
  ]);
  if (saved.length === 0) return { line: t("attendance.hub.none"), links: startNew };
  const latest: Summary = summaryFromRow(saved[0]);
  const counts = [
    ...marks.filter((m) => latest.counts[m.id]).map((m) => t("attendance.hub.markCount", { name: m.name, count: latest.counts[m.id] })),
    ...(latest.unmarked > 0 ? [t("attendance.overview.unmarked", { count: latest.unmarked })] : []),
  ];
  const when = f.dateTime(latest.savedAt ?? latest.startedAt);
  const latestTitle = latest.title ?? t("attendance.untitled");
  return {
    line: counts.length
      ? t("attendance.hub.lastSaved", { title: latestTitle, when, counts: counts.join(", ") })
      : t("attendance.hub.lastSavedEmpty", { title: latestTitle, when }),
    links: startNew,
  };
};

/** The guide's count on Roll calls: how many are open, only when there is one. */
export const guideCounts: NonNullable<ModuleEntry["guideCounts"]> = async (supabase, { t }): Promise<GuideCounts> => {
  const { count } = check(await supabase.from("roll_calls").select("id", { count: "exact", head: true }).eq("status", "open"));
  const n = count ?? 0;
  return n ? { "/attendance": { n, label: t("attendance.hub.open", { count: n }) } } : {};
};
