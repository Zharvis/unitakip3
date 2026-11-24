import type { I18n } from "@/lib/i18n/core";
import { holidayModeText } from "@/modules/schedules/holiday-period";
import type { UniPlan } from "@/modules/schedules/uni-plan";

/**
 * The note a Student account sees while its Uni plan is paused, null while it isn't: Holiday mode
 * (the period in effect, the manual switch, or both) wins over its own outside-paused switch.
 */
export function pausedNote(i18n: Pick<I18n, "t" | "f">, plan: Pick<UniPlan, "holiday" | "outsidePaused">): string | null {
  return holidayModeText(i18n, plan.holiday, "note") ?? (plan.outsidePaused ? i18n.t("myWeek.pausedOutside") : null);
}
