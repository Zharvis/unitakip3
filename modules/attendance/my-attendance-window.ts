// Pure, client-safe caption formatting for a Student account's My attendance rate window.
import { cycleLabel } from "@/lib/cycles";
import type { I18n } from "@/lib/i18n/core";
import type { Period } from "./report-period";

/** Whether `MyAttendance.window` comes from an active Cycle or the Monday-aligned 4-week fallback. */
export type MyAttendanceWindowSource = "cycle" | "fourWeeks";

/** Formats the date-range caption shown on My attendance's Attendance rate card. */
export function rateWindowCaption(
  i18n: Pick<I18n, "t" | "f">,
  window: Period,
  source: MyAttendanceWindowSource,
): string {
  const { t, f } = i18n;
  return source === "cycle"
    ? t("attendance.my.cycleWindow", { cycle: cycleLabel(i18n, { firstDay: window.from, lastDay: window.to }) })
    : t("attendance.my.window", { from: f.isoDate(window.from), to: f.isoDate(window.to) });
}
