// What Attendance contributes to the Core's pages through the Module registry (ADR 0004).
import "server-only";
import type { ModuleEntry } from "@/modules/registry";
import { history } from "./history";
import { guideCounts, hubSummary } from "./hub-summary";
import { studentHomeParts } from "./my-attendance-calendar";
import { StudentPanel } from "./panels/student-panel";
import { AttendanceSettings } from "./settings/section";

export const registryEntry: Omit<ModuleEntry, "manifest"> = {
  studentPanel: StudentPanel,
  hubSummary,
  history,
  /** Roll calls carries the number of open Roll calls. */
  guideCounts,
  settingsSection: AttendanceSettings,
  /** My attendance's 4-week calendar, in the side column. */
  studentHomeParts,
};
