// What Duties contributes to the Core's pages through the Module registry (ADR 0004).
import "server-only";
import type { ModuleEntry } from "@/modules/registry";
import { history } from "./history";
import { staffHomeParts } from "./staff-home";
import { studentHomeParts } from "./student-home";
import { attention } from "./attention";
import { dutiesNotifications } from "./notifications";
import { StudentPanel } from "./panels/student-panel";
import { DutiesSettings } from "./settings/section";

export const registryEntry: Omit<ModuleEntry, "manifest"> = {
  /** The active plan's gaps, on Home's needs-attention row and as Duties' count badge. */
  attention,
  history,
  notifications: dutiesNotifications,
  settingsSection: DutiesSettings,
  studentPanel: StudentPanel,
  staffHomeParts,
  studentHomeParts,
};
