// History (app/[lang]/(app)/history): which audit_log tables it lists, and how an entry reads.
import type { I18n } from "@/lib/i18n/core";
import { isGroupKind, type GroupKind } from "@/lib/group-kind";

/**
 * URL value of the kind filter -> audited tables. Travel times are logged under
 * `student_travel_time` (only `student_id` and `travel_minutes`) and listed with the Uni plans.
 * Settings are logged under `app_settings` (only `holiday_mode` and `active_season_id`).
 * Memberships are logged under `group_members` (inserts and deletes only; `student_id`, `group_id`
 * and `group_kind`, with the student's id as the row id).
 */
export const KINDS = {
  exceptions: ["student_exceptions"],
  uni: ["student_schedule_entries", "student_travel_time"],
  group: ["group_schedule_entries"],
  settings: ["app_settings"],
  memberships: ["group_members"],
} as const;
export type Kind = keyof typeof KINDS;
export type Table = (typeof KINDS)[Kind][number];
export type Action = "insert" | "update" | "delete";

/** The kinds a student filter offers: those whose entries can belong to a student. */
export const STUDENT_KINDS = ["exceptions", "uni", "memberships"] as const satisfies readonly Kind[];

/** The kinds a Group or Club filter lists together: its plan entries and its Membership changes. */
export const GROUP_KINDS = ["group", "memberships"] as const satisfies readonly Kind[];

/** Fields shown in the "what changed" list, in display order. Bookkeeping columns (updated_at …) are left out. */
export const FIELDS = [
  "student_id",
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
] as const;
export type Field = (typeof FIELDS)[number];

/** A snapshot from `old_data` / `new_data`. */
export type RowData = Record<string, unknown>;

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

export function historySubject(table: Table, d: RowData): Subject {
  switch (table) {
    case "group_schedule_entries":
      return { type: "group", id: Number(d.group_id) };
    case "student_exceptions":
    case "student_schedule_entries":
    case "student_travel_time":
      return { type: "student", id: Number(d.student_id) };
    case "app_settings":
      return null;
    case "group_members":
      return { type: "membership", student: Number(d.student_id), group: Number(d.group_id), kind: membershipKind(d) };
    default:
      return unknownTable(table);
  }
}

/** A Membership entry's kind, from its own snapshot (which always carries it). */
export function membershipKind(d: RowData): GroupKind {
  return isGroupKind(d.group_kind) ? d.group_kind : "group";
}

/** One field's value as shown to the user. */
export function historyValue({ t, f }: I18n, names: Names, field: Field, v: unknown): string {
  // No Active season is a state of its own, not a missing value.
  if (field === "active_season_id" && (v === null || v === undefined)) return t("history.noSeason");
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
    case "location_id":
      return names.location(Number(v));
    case "season_id":
    case "active_season_id":
      return names.season(Number(v));
    case "student_id":
      return names.student(Number(v));
    case "group_id":
      return names.group(Number(v));
    case "travel_minutes":
      return t("students.travelTime.minutes", { minutes: Number(v) });
    case "holiday_mode":
      return t(v ? "history.on" : "history.off");
    default:
      return String(v);
  }
}

/** One line describing the entry itself (its state after the change, or before a delete). */
export function historySummary(table: Table, d: RowData, i18n: I18n, names: Names): string {
  const { t, f } = i18n;
  const value = (field: Field, v: unknown) => historyValue(i18n, names, field, v);
  const title = typeof d.title === "string" && d.title ? d.title : null;
  const join = (parts: unknown[]) => parts.filter(Boolean).join(" · ");
  const slot = () => `${f.weekday(Number(d.weekday), "long")} ${f.clock(String(d.start_time))}–${f.clock(String(d.end_time))}`;
  const labelled = (field: Field) => `${t(`history.fields.${field}`)}: ${value(field, d[field])}`;
  switch (table) {
    case "student_exceptions":
      return join([title, `${value("starts_at", d.starts_at)} → ${value("ends_at", d.ends_at)}`, value("location_id", d.location_id), d.note]);
    case "student_travel_time":
      return value("travel_minutes", d.travel_minutes);
    case "student_schedule_entries":
      return join([slot(), title]);
    case "group_schedule_entries":
      return join([slot(), value("location_id", d.location_id), title, t("history.season", { name: names.season(Number(d.season_id)) })]);
    case "app_settings":
      return join([labelled("holiday_mode"), labelled("active_season_id")]);
    case "group_members":
      return join([value("student_id", d.student_id), `${t(`history.membership.${membershipKind(d)}`)}: ${value("group_id", d.group_id)}`]);
    default:
      return unknownTable(table);
  }
}

function unknownTable(table: never): never {
  throw new Error(`History doesn't know the audited table "${String(table)}"`);
}
