// Holiday periods and Holiday mode (see docs/CONTEXT.md): a period is a range of facility-local
// days; Holiday mode is in effect at an instant while the manual switch is on or the instant
// falls inside a period. This module owns their shapes and rules for any caller (Server and
// Client Components); the database checks the same rules and decides what is in effect
// (holiday_at()). Reads and commands are in lib/holiday.ts.
import { UserError, optStr, str } from "@/lib/action";
import type { I18n } from "@/lib/i18n/core";

/** First and last day as "YYYY-MM-DD" (facility-local, both included). */
export type HolidayPeriod = { id: number; firstDay: string; lastDay: string; name: string | null };

/**
 * Whether Holiday mode is in effect, and why: the period the instant falls in (named even while
 * the manual switch is on too), else the manual switch. Null when it isn't in effect.
 */
export type HolidayMode = { reason: "period"; period: HolidayPeriod } | { reason: "manual" } | null;

/** A period as the add and edit forms send it. Throws a UserError. */
export function holidayPeriodFromForm(form: FormData): { first_day: string; last_day: string; name: string | null } {
  const first_day = str(form, "first_day");
  const last_day = str(form, "last_day");
  if (!isDay(first_day) || !isDay(last_day)) throw new UserError("errors.invalidDays");
  if (last_day < first_day) throw new UserError("errors.holidayPeriodOrder");
  return { first_day, last_day, name: optStr(form, "name") };
}

/** A row of holiday_at(). */
export function holidayModeFromRow(row: {
  manual: boolean;
  period_id: number | null;
  period_name: string | null;
  first_day: string | null;
  last_day: string | null;
}): HolidayMode {
  if (row.period_id !== null && row.first_day && row.last_day) {
    return { reason: "period", period: { id: row.period_id, name: row.period_name, firstDay: row.first_day, lastDay: row.last_day } };
  }
  return row.manual ? { reason: "manual" } : null;
}

/** A period as screens name it: its name and days, or just its days. */
export function holidayPeriodLabel({ t, f }: Pick<I18n, "t" | "f">, period: Omit<HolidayPeriod, "id">): string {
  const days =
    period.firstDay === period.lastDay
      ? f.isoDate(period.firstDay)
      : t("holiday.days", { from: f.isoDate(period.firstDay), to: f.isoDate(period.lastDay) });
  return period.name ? t("holiday.named", { name: period.name, days }) : days;
}

/** The badge a student's page shows while Holiday mode is in effect: which period, or the switch. */
export function holidayBadge(i18n: Pick<I18n, "t" | "f">, mode: HolidayMode): string | null {
  if (!mode) return null;
  return mode.reason === "period"
    ? i18n.t("common.holidayPeriodOn", { period: holidayPeriodLabel(i18n, mode.period) })
    : i18n.t("common.holidayModeOn");
}

function isDay(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
