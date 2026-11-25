// Duties' Home tile summary (for Staff and linked active Student accounts) and Staff guide gap
// count badge (Spec #134, Ticket #141).
import "server-only";
import { hasAppAccess } from "@/lib/access";
import { check } from "@/lib/action";
import type { I18n } from "@/lib/i18n/core";
import type { GuideCounts } from "@/lib/module-manifest";
import type { Supabase } from "@/lib/supabase";
import type { HubLink, HubSummary, ModuleEntry } from "@/modules/registry";
import * as catalog from "./duty-types";
import { activeDutyTypes, type DutyType } from "./duty-types-validation";
import { myDuties } from "./my-duties";
import type { MyDuty } from "./my-duties-model";
import * as plans from "./plans";
import type { DutyAssignment } from "./plans-model";

export type ActivePlanCoverage = {
  /** Number of non-retired Duty types in the catalog. */
  totalDutyTypeCount: number;
  /** Number of non-retired Duty types with at least one active Student assigned. */
  coveredDutyTypeCount: number;
  /** Number of non-retired Duty types with zero active Students assigned. */
  unassignedDutyTypeCount: number;
  /** Number of distinct inactive Students still sitting on the active plan. */
  inactiveStudentCount: number;
  /**
   * Number of non-retired Duty types needing Staff attention (either zero active assignees or at
   * least one inactive Student still assigned).
   */
  gapCount: number;
};

/**
 * Computes active-plan coverage and gap counts across non-retired Duty types.
 * Retired Duty types are excluded; a Duty type whose sole assignee became inactive counts as 1 gap
 * (unassigned + inactive student, without double-counting the Duty type).
 */
export function analyzeActivePlanCoverage(
  dutyTypes: readonly DutyType[],
  assignments: readonly DutyAssignment[],
  activeStudentIds: ReadonlySet<number>,
): ActivePlanCoverage {
  const activeTypes = activeDutyTypes(dutyTypes);
  const activeTypeIds = new Set(activeTypes.map((d) => d.id));

  const coveredDutyTypeIds = new Set<number>();
  const dutyTypesWithInactiveIds = new Set<number>();
  const inactiveStudentIds = new Set<number>();

  for (const assignment of assignments) {
    if (!activeTypeIds.has(assignment.dutyTypeId)) continue;
    if (activeStudentIds.has(assignment.studentId)) {
      coveredDutyTypeIds.add(assignment.dutyTypeId);
    } else {
      dutyTypesWithInactiveIds.add(assignment.dutyTypeId);
      inactiveStudentIds.add(assignment.studentId);
    }
  }

  let gapCount = 0;
  for (const dt of activeTypes) {
    if (!coveredDutyTypeIds.has(dt.id) || dutyTypesWithInactiveIds.has(dt.id)) {
      gapCount += 1;
    }
  }

  return {
    totalDutyTypeCount: activeTypes.length,
    coveredDutyTypeCount: coveredDutyTypeIds.size,
    unassignedDutyTypeCount: activeTypes.length - coveredDutyTypeIds.size,
    inactiveStudentCount: inactiveStudentIds.size,
    gapCount,
  };
}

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

  if (coverage.totalDutyTypeCount === 0) {
    return links
      ? { line: t("duties.hub.noActiveTypes"), links }
      : { line: t("duties.hub.noActiveTypes") };
  }

  if (coverage.gapCount === 0) {
    const line = t("duties.hub.allCovered", { count: coverage.totalDutyTypeCount });
    return links ? { line, links } : { line };
  }

  const coverageText = t("duties.hub.coverage", {
    covered: coverage.coveredDutyTypeCount,
    total: coverage.totalDutyTypeCount,
  });
  const gapParts: string[] = [];
  if (coverage.unassignedDutyTypeCount > 0) {
    gapParts.push(t("duties.hub.unassigned", { count: coverage.unassignedDutyTypeCount }));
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

async function loadActiveCoverage(supabase: Supabase): Promise<ActivePlanCoverage | null> {
  const [active, allTypes] = await Promise.all([
    plans.activePlan(supabase),
    catalog.dutyTypes(supabase),
  ]);
  if (!active) return null;

  const assignedStudentIds = [...new Set(active.assignments.map((a) => a.studentId))];
  const activeStudentIds = new Set<number>();
  if (assignedStudentIds.length > 0) {
    const { data: rows } = check(
      await supabase
        .from("students")
        .select("id")
        .in("id", assignedStudentIds)
        .eq("is_active", true),
    );
    for (const row of rows) activeStudentIds.add(row.id);
  }

  return analyzeActivePlanCoverage(allTypes, active.assignments, activeStudentIds);
}

async function hasOpenDraft(supabase: Supabase): Promise<boolean> {
  const { data } = check(
    await supabase.from("duty_plans").select("id").eq("status", "draft").maybeSingle(),
  );
  return data !== null;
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
      loadActiveCoverage(supabase),
      hasOpenDraft(supabase),
    ]);
    return formatStaffHubSummary(coverage, draftOpen, i18n);
  }

  if (viewer.studentId === null) return null;
  const duties = await myDuties(supabase);
  return formatStudentHubSummary(duties, i18n);
};

/** Staff guide gap count badge on `/duties`, omitted when no active plan exists or no gaps exist. */
export const guideCounts: NonNullable<NonNullable<ModuleEntry["guideExtras"]>["counts"]> = async (
  supabase,
  i18n,
): Promise<GuideCounts> => {
  const coverage = await loadActiveCoverage(supabase);
  return formatGuideCounts(coverage, i18n);
};
