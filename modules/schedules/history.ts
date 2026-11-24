// How Schedules' audit entries read in History (lib/history.ts), contributed through its registry
// entry: plans, Exceptions, Travel time, settings and Holiday periods.
import { historyValue, unknownTable, type Field, type HistoryDescriber } from "@/lib/history";
import { holidayPeriodLabel } from "./holiday-period";

type Table =
  | "student_exceptions"
  | "student_schedule_entries"
  | "student_travel_time"
  | "group_schedule_entries"
  | "schedules_settings"
  | "app_settings"
  | "holiday_periods";

/**
 * Travel times are logged under `student_travel_time` (only `student_id` and `travel_minutes`) and
 * listed with the Uni plans. Settings are logged under `schedules_settings` (the whole row) and,
 * before they moved there, under `app_settings` (only `holiday_mode`, `active_season_id` and, since
 * it existed, `uni_plans_expected_from`). Every `app_settings` entry is one of those Schedules
 * settings (the Core has none yet), so the table belongs to Schedules. Holiday periods are logged
 * under `holiday_periods`. All are listed as Settings. Uni plan submissions are logged but not listed.
 */
export const history: HistoryDescriber<Table> = {
  kinds: {
    exceptions: { label: "history.kinds.exceptions", tables: ["student_exceptions"], student: true },
    uni: { label: "history.kinds.uni", tables: ["student_schedule_entries", "student_travel_time"], student: true },
    group: { label: "history.kinds.group", tables: ["group_schedule_entries"], group: true },
    settings: { label: "history.kinds.settings", tables: ["schedules_settings", "app_settings", "holiday_periods"] },
  },
  unlisted: ["uni_plan_submissions", "uni_plan_submission_entries"],

  subject(table, data) {
    switch (table) {
      case "group_schedule_entries":
        return { type: "group", id: Number(data.group_id) };
      case "student_exceptions":
      case "student_schedule_entries":
      case "student_travel_time":
        return { type: "student", id: Number(data.student_id) };
      case "schedules_settings":
      case "app_settings":
      case "holiday_periods":
        return null;
      default:
        return unknownTable(table);
    }
  },

  summary(table, data, i18n, names) {
    const { t, f } = i18n;
    const value = (field: Field, v: unknown) => historyValue(i18n, names, field, v);
    const title = typeof data.title === "string" && data.title ? data.title : null;
    const join = (parts: unknown[]) => parts.filter(Boolean).join(" · ");
    const slot = () => `${f.weekday(Number(data.weekday), "long")} ${f.clock(String(data.start_time))}–${f.clock(String(data.end_time))}`;
    const labelled = (field: Field) => `${t(`history.fields.${field}`)}: ${value(field, data[field])}`;
    switch (table) {
      case "student_exceptions":
        return join([title, `${value("starts_at", data.starts_at)} → ${value("ends_at", data.ends_at)}`, value("location_id", data.location_id), data.note]);
      case "student_travel_time":
        return value("travel_minutes", data.travel_minutes);
      case "student_schedule_entries":
        return join([slot(), title]);
      case "group_schedule_entries":
        return join([slot(), value("location_id", data.location_id), title, t("history.season", { name: names.season(Number(data.season_id)) })]);
      case "schedules_settings":
      case "app_settings":
        // Entries from before "Uni plans expected from" existed don't carry it.
        return join([
          labelled("holiday_mode"),
          labelled("active_season_id"),
          "uni_plans_expected_from" in data && labelled("uni_plans_expected_from"),
        ]);
      case "holiday_periods":
        return holidayPeriodLabel(i18n, {
          firstDay: String(data.first_day),
          lastDay: String(data.last_day),
          name: typeof data.name === "string" ? data.name : null,
        });
      default:
        return unknownTable(table);
    }
  },

  tableLabel({ t }, table, data, groupKind) {
    // Club plan entries share the group table.
    if (table === "group_schedule_entries" && groupKind(Number(data.group_id)) === "club") return t("history.clubEntry");
    return t(`history.tables.${table}`);
  },
};
