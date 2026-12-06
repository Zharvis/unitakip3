// What Attendance contributes to the Core's pages through the Module registry (ADR 0004).
import "server-only";
import type { ModuleEntry } from "@/modules/registry";
import { history } from "./history";
import { guideCounts, hubSummary } from "./hub-summary";
import { studentHomeParts as calendarParts } from "./my-attendance-calendar";
import { StudentPanel } from "./panels/student-panel";
import { studentHomeParts as openRollCallParts } from "./student-home";
import { AttendanceSettings } from "./settings/section";

export const registryEntry: Omit<ModuleEntry, "manifest"> = {
  studentPanel: StudentPanel,
  hubSummary,
  history,
  /** Roll calls carries the number of open Roll calls. */
  guideCounts,
  settingsSection: AttendanceSettings,
  /** A Roll call taker's open Roll calls at the top of Home; My attendance's 4-week calendar in the side column. */
  studentHomeParts: [...openRollCallParts, ...calendarParts],
};
