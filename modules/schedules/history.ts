// How Schedules' audit entries read in History (lib/history.ts), contributed through its registry
// entry: plans, Exceptions, Travel time, settings and Holiday periods, their fields, and the
// Locations they mention. Legacy Season fields degrade gracefully without querying the dropped
// `seasons` table.
import { check } from "@/lib/action";
import { isGroupKind } from "@/lib/group-kind";
import {
  fieldReader,
  joinSummary,
  lookupOr,
  mentionedIds,
  unknownTable,
  type HistoryDescriber,
  type HistoryFields,
  type Lookup,
} from "@/lib/history";
import type { MessageKey } from "@/lib/i18n/core";
import { archiveLabel } from "./archive-name";
import { holidayPeriodLabel } from "./holiday-period";

type Table =
  | "student_exceptions"
  | "student_schedule_entries"
  | "student_travel_time"
  | "group_schedule_entries"
  | "group_plan_archives"
  | "schedules_settings"
  | "app_settings"
  | "holiday_periods";

/**
 * The lifecycle events an Archived plan's audit entries carry (`event` in the snapshot, written by
 * the archive/activate RPCs and the rename trigger), by the action badge they read as. A delete
 * carries none and reads as the plain "removed".
 */
const ARCHIVE_EVENT_LABELS = {
  archived: "history.actions.archived",
  activated: "history.actions.activated",
  renamed: "history.actions.renamed",
} as const satisfies Record<string, MessageKey>;

type ArchiveEvent = keyof typeof ARCHIVE_EVENT_LABELS;

function isArchiveEvent(v: unknown): v is ArchiveEvent {
  return typeof v === "string" && Object.hasOwn(ARCHIVE_EVENT_LABELS, v);
}

/** The names Schedules' entries mention beyond the Core's: Locations, deleted ones included. */
type Names = { location: Lookup };

const LOCATION_FIELDS = ["location_id"];

const fields = {
  // Legacy field from before Seasons were removed (ADR 0007): always reads as a deleted fallback.
  season_id: { label: "history.fields.season_id", read: (v, { t }) => t("history.deletedItem", { id: Number(v) }) },
  weekday: { label: "history.fields.weekday", read: (v, { f }) => f.weekday(Number(v), "long") },
  start_time: { label: "history.fields.start_time", read: (v, { f }) => f.clock(String(v)) },
  end_time: { label: "history.fields.end_time", read: (v, { f }) => f.clock(String(v)) },
  starts_at: { label: "history.fields.starts_at", read: (v, { f }) => f.dateTime(String(v)) },
  ends_at: { label: "history.fields.ends_at", read: (v, { f }) => f.dateTime(String(v)) },
  location_id: { label: "history.fields.location_id", read: (v, _, names) => names.location(Number(v)) },
  title: { label: "history.fields.title" },
  note: { label: "history.fields.note" },
  travel_minutes: { label: "history.fields.travel_minutes", read: (v, { t }) => t("students.travelTime.minutes", { minutes: Number(v) }) },
  holiday_mode: { label: "history.fields.holiday_mode", read: (v, { t }) => t(v ? "history.on" : "history.off") },
  // Legacy field from before Seasons were removed (ADR 0007); no Active season stays "none".
  active_season_id: {
    label: "history.fields.active_season_id",
    none: "history.noSeason",
    read: (v, { t }) => t("history.deletedItem", { id: Number(v) }),
  },
  first_day: { label: "history.fields.first_day", read: (v, { f }) => f.isoDate(String(v)) },
  last_day: { label: "history.fields.last_day", read: (v, { f }) => f.isoDate(String(v)) },
  name: { label: "history.fields.name", none: "history.noName" },
  // Neither is clearing "Uni plans expected from": it flags nobody.
  uni_plans_expected_from: { label: "history.fields.uni_plans_expected_from", none: "history.noDate", read: (v, { f }) => f.isoDate(String(v)) },
} satisfies HistoryFields<Names>;

/**
 * Travel times are logged under `student_travel_time` (only `student_id` and `travel_minutes`) and
 * listed with the Uni plans. Settings are logged under `schedules_settings` (the whole row) and,
 * before they moved there, under `app_settings` (only `holiday_mode`, `active_season_id` and, since
 * it existed, `uni_plans_expected_from`). Every `app_settings` entry is one of those Schedules
 * settings (the Core has none yet), so the table belongs to Schedules. Holiday periods are logged
 * under `holiday_periods`. All are listed as Settings. Uni plan submissions are logged but not listed.
 */
export const history: HistoryDescriber<Table, Names> = {
  kinds: {
    exceptions: { label: "history.kinds.exceptions", tables: ["student_exceptions"], student: true },
    uni: { label: "history.kinds.uni", tables: ["student_schedule_entries", "student_travel_time"], student: true },
    group: { label: "history.kinds.group", tables: ["group_schedule_entries", "group_plan_archives"], group: true },
    settings: { label: "history.kinds.settings", tables: ["schedules_settings", "app_settings", "holiday_periods"] },
  },
  unlisted: ["uni_plan_submissions", "uni_plan_submission_entries"],
  fields,

  /** The Locations the entries mention, by name; a deleted one by its fallback. */
  async names(supabase, entries, i18n) {
    const byId = ({ data }: { data: { id: number; name: string }[] }) => new Map(data.map((x) => [x.id, x]));
    const locations = await supabase
      .from("locations")
      .select("id, name")
      .in("id", mentionedIds(entries, LOCATION_FIELDS))
      .then(check)
      .then(byId);
    return { location: lookupOr(locations, i18n) };
  },

  subject(table, data) {
    switch (table) {
      case "group_schedule_entries":
      case "group_plan_archives":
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
    const value = fieldReader(fields, i18n, names);
    const title = typeof data.title === "string" && data.title ? data.title : null;
    const slot = () => `${f.weekday(Number(data.weekday), "long")} ${f.clock(String(data.start_time))}–${f.clock(String(data.end_time))}`;
    const labelled = (field: keyof typeof fields) => `${t(fields[field].label)}: ${value(field, data[field])}`;
    switch (table) {
      case "student_exceptions":
        return joinSummary([title, `${value("starts_at", data.starts_at)} → ${value("ends_at", data.ends_at)}`, value("location_id", data.location_id), data.note]);
      case "student_travel_time":
        return value("travel_minutes", data.travel_minutes);
      case "student_schedule_entries":
        return joinSummary([slot(), title]);
      case "group_schedule_entries":
        return joinSummary([slot(), value("location_id", data.location_id), title]);
      case "group_plan_archives": {
        const archiveName = typeof data.name === "string" && data.name ? data.name : null;
        const label =
          typeof data.archived_at === "string" ? archiveLabel({ name: archiveName, archived_at: data.archived_at }, f) : archiveName;
        const count =
          typeof data.entry_count === "number" ? t("history.planArchiveEntries", { count: data.entry_count }) : null;
        return joinSummary([label, count]);
      }
      case "schedules_settings":
      case "app_settings":
        // Entries from after Seasons were removed omit `active_season_id`; entries from before
        // "Uni plans expected from" existed don't carry it.
        return joinSummary([
          labelled("holiday_mode"),
          "active_season_id" in data && labelled("active_season_id"),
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
    // Club plan entries and Archived plans share the group tables.
    if (table === "group_schedule_entries" && groupKind(Number(data.group_id)) === "club") return t("history.clubEntry");
    if (table === "group_plan_archives") {
      const kind = isGroupKind(data.group_kind) ? data.group_kind : groupKind(Number(data.group_id));
      return t(kind === "club" ? "history.clubPlanArchive" : "history.tables.group_plan_archives");
    }
    return t(`history.tables.${table}`);
  },

  actionLabel({ t }, entry) {
    if (entry.table !== "group_plan_archives") return null;
    // A deleted Archived plan reads as plainly removed, whatever event its last snapshot carried.
    if (entry.action === "delete") return null;
    const event = entry.after?.event;
    return isArchiveEvent(event) ? t(ARCHIVE_EVENT_LABELS[event]) : null;
  },
};
