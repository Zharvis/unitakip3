// History (app/[lang]/(staff)/(core)/history): which audit_log tables it lists, and how an entry reads.
import type { I18n } from "@/lib/i18n/core";
import { isGroupKind, type GroupKind } from "@/lib/group-kind";

/**
 * URL value of the kind filter -> audited tables. Travel times are logged under
 * `student_travel_time` (only `student_id` and `travel_minutes`) and listed with the Uni plans.
 * Settings are logged under `schedules_settings` (the whole row) and, before they moved there, under
 * `app_settings` (only `holiday_mode`, `active_season_id` and, since it existed,
 * `uni_plans_expected_from`); Holiday periods under `holiday_periods`. All are listed as Settings.
 * A Student's own record is logged under `students` (its fields under `student_id`, without Travel time).
 * Memberships are logged under `group_members` (inserts and deletes only, a change in place as both; `student_id`, `group_id`
 * and `group_kind`, with the student's id as the row id).
 */
export const KINDS = {
  exceptions: ["student_exceptions"],
  uni: ["student_schedule_entries", "student_travel_time"],
  group: ["group_schedule_entries"],
  settings: ["schedules_settings", "app_settings", "holiday_periods"],
  students: ["students"],
  memberships: ["group_members"],
} as const;
export type Kind = keyof typeof KINDS;
export type Table = (typeof KINDS)[Kind][number];
export type Action = "insert" | "update" | "delete";

/** The kinds a student filter offers: those whose entries can belong to a student. */
export const STUDENT_KINDS = ["exceptions", "uni", "students", "memberships"] as const satisfies readonly Kind[];

/** The kinds a Group or Club filter lists together: its plan entries and its Membership changes. */
export const GROUP_KINDS = ["group", "memberships"] as const satisfies readonly Kind[];

/** Fields shown in the "what changed" list, in display order. Bookkeeping columns (updated_at …) are left out. */
export const FIELDS = [
  "student_id",
  "first_name",
  "last_name",
  "is_active",
  "outside_paused",
  "notes",
  "group_id",
  "season_id",
  "weekday",
  "start_time",
  "end_time",
  "starts_at",
  "ends_at",
  "location_id",
  "title",
  "note",
  "travel_minutes",
  "holiday_mode",
  "active_season_id",
  "first_day",
  "last_day",
  "name",
  "uni_plans_expected_from",
] as const;
export type Field = (typeof FIELDS)[number];

/** A snapshot from `old_data` / `new_data`. */
export type RowData = Record<string, unknown>;

/** One audit_log entry as History reads it: its table, action and snapshots before and after. */
export type HistoryEntry = { table: Table; action: Action; before: RowData | null; after: RowData | null };

/** Display names for the ids an entry mentions (deleted ones included). */
export type Names = {
  student: (id: number) => string;
  group: (id: number) => string;
  location: (id: number) => string;
  season: (id: number) => string;
};

/**
 * What an entry belongs to, for linking it and for the student / Group filters; null for app-wide
 * settings. A Membership belongs to both its student and its Group or Club (kind from the entry,
 * so it is known after the Group or Club was deleted).
 */
export type Subject =
  | { type: "student" | "group"; id: number }
  | { type: "membership"; student: number; group: number; kind: GroupKind }
  | null;

export function historySubject(table: Table, data: RowData): Subject {
  switch (table) {
    case "group_schedule_entries":
      return { type: "group", id: Number(data.group_id) };
    case "student_exceptions":
    case "student_schedule_entries":
    case "student_travel_time":
    case "students":
      return { type: "student", id: Number(data.student_id) };
    case "schedules_settings":
    case "app_settings":
    case "holiday_periods":
      return null;
    case "group_members":
      return { type: "membership", student: Number(data.student_id), group: Number(data.group_id), kind: membershipKind(data) };
    default:
      return unknownTable(table);
  }
}

/** A Membership entry's kind, from its own snapshot (the audit trigger always writes it). */
export function membershipKind(data: RowData): GroupKind {
  if (!isGroupKind(data.group_kind)) throw new Error(`Membership entry without a Group kind: ${JSON.stringify(data)}`);
  return data.group_kind;
}

/** What the entry changed, as shown next to its badge ("club plan entry", "settings" …). */
export function historyTableLabel({ t }: I18n, entry: HistoryEntry, groupKind: (id: number) => GroupKind): string {
  const data = entry.after ?? entry.before ?? {};
  // Club plan entries and Club Memberships share the group tables.
  if (entry.table === "group_schedule_entries" && groupKind(Number(data.group_id)) === "club") return t("history.clubEntry");
  if (entry.table === "group_members" && membershipKind(data) === "club") return t("history.clubMembership");
  return t(`history.tables.${entry.table}`);
}

/** One field's value as shown to the user. */
export function historyValue({ t, f }: I18n, names: Names, field: Field, v: unknown): string {
  // No Active season is a state of its own, not a missing value.
  if (field === "active_season_id" && (v === null || v === undefined)) return t("history.noSeason");
  // Neither is clearing "Uni plans expected from": it flags nobody.
  if (field === "uni_plans_expected_from" && (v === null || v === undefined)) return t("history.noDate");
  if (v === null || v === undefined || v === "") return "—";
  switch (field) {
    case "weekday":
      return f.weekday(Number(v), "long");
    case "start_time":
    case "end_time":
      return f.clock(String(v));
    case "starts_at":
    case "ends_at":
      return f.dateTime(String(v));
    case "first_day":
    case "last_day":
      return f.isoDate(String(v));
    case "location_id":
      return names.location(Number(v));
    case "season_id":
    case "active_season_id":
      return names.season(Number(v));
    case "student_id":
      return names.student(Number(v));
    case "group_id":
      return names.group(Number(v));
    case "uni_plans_expected_from":
      return f.isoDate(String(v));
    case "travel_minutes":
      return t("students.travelTime.minutes", { minutes: Number(v) });
    case "holiday_mode":
    case "outside_paused":
      return t(v ? "history.on" : "history.off");
    case "is_active":
      return t(v ? "history.active" : "history.inactive");
    default:
      return String(v);
  }
}

/** One line describing the entry itself (its state after the change, or before a delete). */
export function historySummary(table: Table, data: RowData, i18n: I18n, names: Names): string {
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
      return holidayPeriodLabel(i18n, String(data.first_day), String(data.last_day), typeof data.name === "string" ? data.name : null);
    case "students":
      // From the snapshot, so a deleted Student's entries keep their name.
      return join([
        t("common.fullName", { first: String(data.first_name), last: String(data.last_name) }),
        data.is_active === false && t("history.inactive"),
        data.outside_paused === true && t("history.planPaused"),
      ]);
    case "group_members":
      return join([value("student_id", data.student_id), `${t(`history.membership.${membershipKind(data)}`)}: ${value("group_id", data.group_id)}`]);
    default:
      return unknownTable(table);
  }
}

/** The fields an update changed, in display order; none for an added or removed entry. */
export function historyChanges({ action, before, after }: HistoryEntry): Field[] {
  if (action !== "update" || !before || !after) return [];
  return FIELDS.filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
}

/**
 * The entry's action as shown in its badge. An update to a Student's own record that changed one
 * thing says what it was (paused, resumed, deactivated, reactivated, renamed, notes changed);
 * anything else says added, changed or removed.
 */
export function historyActionLabel({ t }: I18n, entry: HistoryEntry): string {
  const { table, action, after } = entry;
  if (table === "students" && after) {
    const changed = historyChanges(entry);
    const changedOnly = (...fields: Field[]) => changed.length > 0 && changed.every((field) => fields.includes(field));
    if (changedOnly("outside_paused")) return t(after.outside_paused ? "history.actions.paused" : "history.actions.resumed");
    if (changedOnly("is_active")) return t(after.is_active ? "history.actions.reactivated" : "history.actions.deactivated");
    if (changedOnly("first_name", "last_name")) return t("history.actions.renamed");
    if (changedOnly("notes")) return t("history.actions.notesChanged");
  }
  return t(`history.actions.${action}`);
}

function unknownTable(table: never): never {
  throw new Error(`History doesn't know the audited table "${String(table)}"`);
}

/**
 * A Holiday period as screens name it, as Schedules' `holidayPeriodLabel` does
 * (modules/schedules/holiday-period.ts); the Core may not import a Module, so History keeps its
 * own copy until Modules describe their own audit kinds through the registry.
 */
function holidayPeriodLabel({ t, f }: Pick<I18n, "t" | "f">, firstDay: string, lastDay: string, name: string | null): string {
  const days = firstDay === lastDay ? f.isoDate(firstDay) : t("holiday.days", { from: f.isoDate(firstDay), to: f.isoDate(lastDay) });
  return name ? t("holiday.named", { name, days }) : days;
}
