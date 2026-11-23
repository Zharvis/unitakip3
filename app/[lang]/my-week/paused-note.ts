import type { I18n } from "@/lib/i18n/core";
import { holidayPeriodLabel } from "@/lib/holiday-period";
import type { UniPlan } from "@/lib/uni-plan";

/**
 * The note a Student account sees while its Uni plan is paused (uniPlan.of's `paused`): the
 * Holiday period in effect, the manual Holiday mode switch, or its own outside-paused switch.
 */
export function pausedNote(i18n: Pick<I18n, "t" | "f">, plan: Pick<UniPlan, "paused" | "holiday">): string | null {
  if (plan.paused === "holiday") {
    return plan.holiday?.reason === "period"
      ? i18n.t("myWeek.pausedHolidayPeriod", { period: holidayPeriodLabel(i18n, plan.holiday.period) })
      : i18n.t("myWeek.pausedHoliday");
  }
  return plan.paused === "outside" ? i18n.t("myWeek.pausedOutside") : null;
}
