// Holiday periods and Holiday mode (see docs/CONTEXT.md): a period is a range of facility-local
// days; Holiday mode is in effect at an instant while the manual switch is on or the instant
// falls inside a period. This module owns their shapes and rules for any caller (Server and
// Client Components); the database checks the same rules and decides what is in effect
// (holiday_at()). Reads and commands are in modules/schedules/holiday.ts.
import { UserError, optStr, str } from "@/lib/action";
import type { I18n, MessageKey } from "@/lib/i18n/core";
import { isDayKey } from "@/lib/time";

/** First and last day as "YYYY-MM-DD" (facility-local, both included). */
export type HolidayPeriod = { id: number; firstDay: string; lastDay: string; name: string | null };

/**
 * Whether Holiday mode is in effect, and why: the period the instant falls in (null for none) and
 * whether the manual switch is on; both may hold at once. Null when it isn't in effect.
 */
export type HolidayMode = { period: HolidayPeriod; manual: boolean } | { period: null; manual: true } | null;

/** A row of holiday_at(); the period columns are null outside a period. */
export type HolidayAtRow = {
  manual: boolean;
  period_id: number | null;
  period_name: string | null;
  first_day: string | null;
  last_day: string | null;
};

/** A period as the add and edit forms send it. Throws a UserError. */
export function holidayPeriodFromForm(form: FormData): { first_day: string; last_day: string; name: string | null } {
  const first_day = str(form, "first_day");
  const last_day = str(form, "last_day");
  if (!isDayKey(first_day) || !isDayKey(last_day)) throw new UserError("errors.invalidDays");
  if (last_day < first_day) throw new UserError("errors.holidayPeriodOrder");
  return { first_day, last_day, name: optStr(form, "name") };
}

/** A row of holiday_at(). */
export function holidayModeFromRow(row: HolidayAtRow): HolidayMode {
  if (row.period_id !== null && row.first_day && row.last_day) {
    const period = { id: row.period_id, name: row.period_name, firstDay: row.first_day, lastDay: row.last_day };
    return { period, manual: row.manual };
  }
  return row.manual ? { period: null, manual: true } : null;
}

/** The periods in effect on `today` ("YYYY-MM-DD", facility-local) or still to come, in the given order. */
export function currentAndUpcoming<P extends Pick<HolidayPeriod, "lastDay">>(periods: readonly P[], today: string): P[] {
  return periods.filter((p) => p.lastDay >= today);
}

/** A period as screens name it: its name and days, or just its days. */
export function holidayPeriodLabel({ t, f }: Pick<I18n, "t" | "f">, period: Omit<HolidayPeriod, "id">): string {
  const days =
    period.firstDay === period.lastDay
      ? f.isoDate(period.firstDay)
      : t("holiday.days", { from: f.isoDate(period.firstDay), to: f.isoDate(period.lastDay) });
  return period.name ? t("holiday.named", { name: period.name, days }) : days;
}

/** The messages each place uses to say why Holiday mode is in effect. */
const HOLIDAY_MODE_TEXT = {
  /** The badge on a student's pages. */
  badge: { manual: "common.holidayModeOn", period: "common.holidayPeriodOn", both: "common.holidayPeriodAndModeOn" },
  /** The Live board's notice, and staff Home's. */
  board: { manual: "board.holidayMode", period: "board.holidayPeriod", both: "board.holidayPeriodAndMode" },
  /** The note on a Student account's pages. */
  note: { manual: "myWeek.pausedHoliday", period: "myWeek.pausedHolidayPeriod", both: "myWeek.pausedHolidayPeriodAndMode" },
} as const satisfies Record<string, Record<"manual" | "period" | "both", MessageKey>>;

/**
 * What a screen says while Holiday mode is in effect: the period, the manual switch, or both.
 * Null while it isn't in effect.
 */
export function holidayModeText(
  i18n: Pick<I18n, "t" | "f">,
  mode: HolidayMode,
  place: keyof typeof HOLIDAY_MODE_TEXT,
): string | null {
  if (!mode) return null;
  const keys = HOLIDAY_MODE_TEXT[place];
  if (!mode.period) return i18n.t(keys.manual);
  const period = holidayPeriodLabel(i18n, mode.period);
  return i18n.t(mode.manual ? keys.both : keys.period, { period });
}
