// What Schedules contributes to the Core's pages through the Module registry (ADR 0004).
import "server-only";
import type { GuideCounts } from "@/lib/module-manifest";
import type { ModuleEntry } from "@/modules/registry";
import { history } from "./history";
import { staffHomeParts } from "./staff-home";
import { studentHomeParts } from "./student-home";
import { schedulesNotifications } from "./notifications";
import { GroupPanel } from "./panels/group-panel";
import { StudentPanel } from "./panels/student-panel";
import { groupSummaries } from "./group-summaries";
import { studentBadges } from "./student-badges";
import { SchedulesSettings } from "./settings/section";
import { pendingCount } from "./uni-plan-submission";

export const registryEntry: Omit<ModuleEntry, "manifest"> = {

  /** Waiting Uni plan submissions, on staff Home's needs-attention row. */
  async attention(supabase, { t }) {
    const count = await pendingCount(supabase);
    return [{ id: "waitingSubmissions", label: t("nav.pendingSubmissions", { count }), href: "/submissions", count }];
  },

  history,

  notifications: schedulesNotifications,

  /** Uni plans carries the Uni plan submissions waiting for review. */
  async guideCounts(supabase, { t }): Promise<GuideCounts> {
    const n = await pendingCount(supabase);
    return n ? { "/submissions": { n, label: t("nav.pendingSubmissions", { count: n }) } } : {};
  },

  settingsSection: SchedulesSettings,

  groupPanel: GroupPanel,

  studentPanel: StudentPanel,

  studentBadges,

  groupSummaries,
  staffHomeParts,
  studentHomeParts,
};
