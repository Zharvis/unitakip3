// Duties' Home tile summary (for Staff and linked active Student accounts) and Staff guide gap
// count badge (Spec #134, Ticket #141).
import "server-only";
import { hasAppAccess } from "@/lib/access";
import type { I18n } from "@/lib/i18n/core";
import type { GuideCounts } from "@/lib/module-manifest";
import type { HubLink, HubSummary, ModuleEntry } from "@/modules/registry";
import { myDuties } from "./my-duties";
import type { MyDuty } from "./my-duties-model";
import * as plans from "./plans";
import type { CoverageSummary } from "./workspace-model";

export type ActivePlanCoverage = Pick<
  CoverageSummary,
  "totalDutyTypes" | "coveredCount" | "unassignedCount" | "inactiveStudentCount" | "gapCount"
>;

/** Formats the Staff guide badge on `/duties`, omitted when no active plan exists or no gaps exist. */
export function formatGuideCounts(
  coverage: ActivePlanCoverage | null,
  { t }: Pick<I18n, "t">,
): GuideCounts {
  if (!coverage || coverage.gapCount <= 0) return {};
  return {
    "/duties": {
      n: coverage.gapCount,
      label: t("duties.hub.guideGaps", { count: coverage.gapCount }),
    },
  };
}

/** Formats the Staff Home Duties tile from active-plan coverage and open-draft state. */
export function formatStaffHubSummary(
  coverage: ActivePlanCoverage | null,
  hasDraft: boolean,
  { t }: Pick<I18n, "t">,
): NonNullable<HubSummary> {
  const links: readonly HubLink[] | undefined = hasDraft
    ? [{ label: t("duties.active.continueDraft"), href: "/duties/draft" }]
    : undefined;

  if (!coverage) {
    return links ? { line: t("duties.hub.noPlan"), links } : { line: t("duties.hub.noPlan") };
  }

  if (coverage.totalDutyTypes === 0) {
    return links
      ? { line: t("duties.hub.noActiveTypes"), links }
      : { line: t("duties.hub.noActiveTypes") };
  }

  if (coverage.gapCount === 0) {
    const line = t("duties.hub.allCovered", { count: coverage.totalDutyTypes });
    return links ? { line, links } : { line };
  }

  const coverageText = t("duties.hub.coverage", {
    covered: coverage.coveredCount,
    total: coverage.totalDutyTypes,
  });
  const gapParts: string[] = [];
  if (coverage.unassignedCount > 0) {
    gapParts.push(t("duties.hub.unassigned", { count: coverage.unassignedCount }));
  }
  if (coverage.inactiveStudentCount > 0) {
    gapParts.push(t("duties.hub.inactiveStudents", { count: coverage.inactiveStudentCount }));
  }
  const line = t("duties.hub.withGaps", {
    coverage: coverageText,
    gaps: gapParts.join(" · "),
  });

  return links ? { line, tone: "attention", links } : { line, tone: "attention" };
}

/** Formats the Student Home Duties tile from the caller's own active Duties (from `my_duties()`). */
export function formatStudentHubSummary(
  duties: readonly MyDuty[],
  { t }: Pick<I18n, "t">,
): NonNullable<HubSummary> {
  if (duties.length === 0) {
    return { line: t("duties.my.empty") };
  }
  return { line: duties.map((d) => d.dutyName).join(", ") };
}

/**
 * Duties' Home tile summary:
 * - Staff: active Duty plan coverage, gap attention tone, and a direct "Continue draft" link when
 *   a draft is open.
 * - Linked active Student account: current active Duty name(s) (or "No duties assigned") read
 *   strictly via `my_duties()`.
 * - Unlinked, inactive, or pending accounts: `null` (tile hidden).
 */
export const hubSummary: ModuleEntry["hubSummary"] = async (
  supabase,
  i18n,
  viewer,
): Promise<HubSummary> => {
  if (hasAppAccess(viewer.role)) {
    const [coverage, draftOpen] = await Promise.all([
      plans.activePlanCoverage(supabase),
      plans.hasOpenDraft(supabase),
    ]);
    return formatStaffHubSummary(coverage, draftOpen, i18n);
  }

  if (viewer.studentId === null) return null;
  const duties = await myDuties(supabase);
  return formatStudentHubSummary(duties, i18n);
};

/** Staff guide gap count badge on `/duties`, omitted when no active plan exists or no gaps exist. */
export const guideCounts: NonNullable<ModuleEntry["guideCounts"]> = async (
  supabase,
  i18n,
): Promise<GuideCounts> => {
  const coverage = await plans.activePlanCoverage(supabase);
  return formatGuideCounts(coverage, i18n);
};
