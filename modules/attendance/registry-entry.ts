// What Attendance contributes to the Core's pages through the Module registry (ADR 0004).
import "server-only";
import type { ModuleEntry } from "@/modules/registry";
import { history } from "./history";
import { attention } from "./attention";
import { studentHomeParts as calendarParts } from "./my-attendance-calendar";
import { StudentPanel } from "./panels/student-panel";
import { staffHomeParts } from "./staff-home";
import { studentHomeParts as openRollCallParts } from "./student-home";
import { AttendanceSettings } from "./settings/section";

export const registryEntry: Omit<ModuleEntry, "manifest"> = {
  studentPanel: StudentPanel,
  /** The open Roll calls, on Home's needs-attention row and as Roll calls' count badge. */
  attention,
  history,
  settingsSection: AttendanceSettings,
  /** A Roll call taker's open Roll calls at the top of Home; My attendance's 4-week calendar in the side column. */
  studentHomeParts: [...openRollCallParts, ...calendarParts],
  /** The Attendance rate today and this week with a 14-day trend, linking to the Report. */
  staffHomeParts,
};
