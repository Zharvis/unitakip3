// Duties' Staff guide gap count badge (Spec #134, Ticket #141).
import "server-only";
import type { I18n } from "@/lib/i18n/core";
import type { GuideCounts } from "@/lib/module-manifest";
import type { ModuleEntry } from "@/modules/registry";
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

/** Staff guide gap count badge on `/duties`, omitted when no active plan exists or no gaps exist. */
export const guideCounts: NonNullable<ModuleEntry["guideCounts"]> = async (
  supabase,
  i18n,
): Promise<GuideCounts> => {
  const coverage = await plans.activePlanCoverage(supabase);
  return formatGuideCounts(coverage, i18n);
};
