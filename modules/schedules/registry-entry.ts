// What Schedules contributes to the Core's pages through the Module registry (ADR 0004).
import "server-only";
import { check } from "@/lib/action";
import { getGroups } from "@/lib/data";
import { kindSections, type GroupKind } from "@/lib/group-kind";
import { groupSections } from "@/lib/group-sections";
import { groupOf } from "@/lib/membership";
import type { GuideCounts, GuideEntry } from "@/lib/module-manifest";
import type { ModuleEntry } from "@/modules/registry";
import { hubSummary } from "./hub-summary";
import { history } from "./history";
import { schedulesNotifications } from "./notifications";
import { SchedulesSettings } from "./settings/section";
import { pendingCount } from "./uni-plan-submission";

export const registryEntry: Omit<ModuleEntry, "manifest"> = {
  hubSummary,

  history,

  notifications: schedulesNotifications,

  guideExtras: {
    /** Students carries the Uni plan submissions waiting for review. */
    async counts(supabase, { t }): Promise<GuideCounts> {
      const n = await pendingCount(supabase);
      return n ? { "/students": { n, label: t("nav.pendingSubmissions", { count: n }) } } : {};
    },

    /**
     * The active students (under a heading per Group, Groups A–Z, students A–Z), the Groups and the
     * Clubs, listed under their rows.
     */
    async lists(supabase, { t, locale }) {
      const [students, groups] = await Promise.all([
        supabase
          .from("students")
          .select("id, first_name, last_name, uni_plan_submissions(id, status), group_members(group_id, group_kind)")
          .eq("is_active", true)
          .eq("uni_plan_submissions.status", "pending")
          .then(check)
          .then((r) => r.data),
        getGroups(supabase),
      ]);
      const collator = new Intl.Collator(locale);
      const initial = (s: string) => s.trim().charAt(0);
      const sections = kindSections(groups);
      const ofKind = (kind: GroupKind) =>
        sections
          .find((s) => s.kind === kind)!
          .items.map((g) => ({ id: g.id, name: g.name, color: g.color }))
          .sort((a, b) => collator.compare(a.name, b.name));
      const groupList = ofKind("group");
      const bySection = groupSections(
        students.map((s) => ({
          id: s.id,
          name: t("common.fullName", { first: s.first_name, last: s.last_name }),
          initials: (initial(s.first_name) + initial(s.last_name)).toLocaleUpperCase(locale),
          flagged: s.uni_plan_submissions.length > 0,
          groupId: groupOf(s.group_members),
        })),
        groupList,
        collator.compare,
      );
      // Headings only when some student has a Group.
      const headed = bySection.some((s) => s.group);
      const flag = t("nav.pendingSubmission");
      const marks = (kind: "groups" | "clubs", list: typeof groupList): GuideEntry[] =>
        list.map((g) => ({ href: `/${kind}/${g.id}`, name: g.name, color: g.color }));
      return {
        "/students": bySection.flatMap(({ group, students }) =>
          students.map((s, i) => ({
            href: `/students/${s.id}`,
            name: s.name,
            initials: s.initials,
            flag: s.flagged ? flag : undefined,
            heading: headed && i === 0 ? (group?.name ?? t("students.groups.noGroup")) : undefined,
          })),
        ),
        "/groups": marks("groups", groupList),
        "/clubs": marks("clubs", ofKind("club")),
      };
    },
  },

  settingsSection: SchedulesSettings,
};
