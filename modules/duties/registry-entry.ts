// What Duties contributes to the Core's pages through the Module registry (ADR 0004).
import "server-only";
import type { ModuleEntry } from "@/modules/registry";
import { history } from "./history";
import { staffHomeParts } from "./staff-home";
import { studentHomeParts } from "./student-home";
import { guideCounts } from "./guide-counts";
import { dutiesNotifications } from "./notifications";
import { StudentPanel } from "./panels/student-panel";
import { DutiesSettings } from "./settings/section";

export const registryEntry: Omit<ModuleEntry, "manifest"> = {
  /** Duties carries the active plan's gap count badge in the Staff navigation. */
  guideCounts,
  history,
  notifications: dutiesNotifications,
  settingsSection: DutiesSettings,
  studentPanel: StudentPanel,
  staffHomeParts,
  studentHomeParts,
};
