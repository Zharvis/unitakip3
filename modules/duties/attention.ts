// Duties' gaps in the active Duty plan, for staff Home's needs-attention row and the count badge on
// Duties in the navigation (the registry derives both from `attention`). Spec #134, Ticket #141.
import "server-only";
import type { I18n } from "@/lib/i18n/core";
import type { AttentionItem } from "@/lib/staff-home";
import type { ModuleEntry } from "@/modules/registry";
import * as plans from "./plans";
import type { CoverageSummary } from "./workspace-model";

export type ActivePlanCoverage = Pick<
  CoverageSummary,
  "totalDutyTypes" | "coveredCount" | "unassignedCount" | "inactiveStudentCount" | "gapCount"
>;

/** The active plan's gaps as an item linking to Duties; nothing without an active plan or gaps. */
export function gapAttention(coverage: ActivePlanCoverage | null, { t }: Pick<I18n, "t">): AttentionItem[] {
  if (!coverage || coverage.gapCount <= 0) return [];
  const count = coverage.gapCount;
  return [{ id: "dutyGaps", label: t("duties.hub.guideGaps", { count }), href: "/duties", count }];
}

/** The active Duty plan's gaps (unassigned Duty types and inactive Students), linking to Duties. */
export const attention: NonNullable<ModuleEntry["attention"]> = async (supabase, i18n) =>
  gapAttention(await plans.activePlanCoverage(supabase), i18n);
