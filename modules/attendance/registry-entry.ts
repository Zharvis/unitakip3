// What Attendance contributes to the Core's pages through the Module registry (ADR 0004).
import "server-only";
import type { ModuleEntry } from "@/modules/registry";
import { history } from "./history";
import { guideCounts, hubSummary } from "./hub-summary";
import { AttendanceSettings } from "./settings/section";

export const registryEntry: Omit<ModuleEntry, "manifest"> = {
  hubSummary,
  history,
  /** Roll calls carries the number of open Roll calls. */
  guideExtras: { counts: guideCounts },
  settingsSection: AttendanceSettings,
};
