// What Duties contributes to the Core's pages through the Module registry (ADR 0004).
// Home tile summary stays null until the Duties pages ship in #136–#140.
import "server-only";
import type { ModuleEntry } from "@/modules/registry";
import { history } from "./history";
import { dutiesNotifications } from "./notifications";
import { DutiesSettings } from "./settings/section";

export const registryEntry: Omit<ModuleEntry, "manifest"> = {
  hubSummary: async () => null,
  history,
  notifications: dutiesNotifications,
  settingsSection: DutiesSettings,
};
