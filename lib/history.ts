// History (app/[lang]/(staff)/(core)/history): which audit_log tables it lists, under which Module,
// and how an entry reads. The Core describes its own kinds here (Students, Memberships); each
// Module describes its kinds through its registry entry, and the registry joins them all
// (`historyCatalog`) for the History page.
import type { I18n, MessageKey } from "@/lib/i18n/core";
import { isGroupKind, type GroupKind } from "@/lib/group-kind";

export type Action = "insert" | "update" | "delete";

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
export type HistoryEntry = { table: string; action: Action; before: RowData | null; after: RowData | null };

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

/** One value of the kind filter; its URL value is its key in `HistoryDescriber.kinds`. */
export type HistoryKind<T extends string = string> = {
  label: MessageKey;
  /** The audited tables (`audit_log.table_name`) it lists. */
  tables: readonly T[];
  /** Offered with a student filter: its entries can belong to a student. */
  student?: true;
  /** Listed with a Group or Club filter: its entries can belong to a Group or Club. */
  group?: true;
};

/** How the Core or a Module describes the audit entries of the tables it owns. */
export type HistoryDescriber<T extends string = string> = {
  /** The kind filter's values, in display order. Keys are unique across the Core and every Module. */
  kinds: Record<string, HistoryKind<T>>;
  /** Audited tables it owns that History doesn't list; they still belong to it. */
  unlisted?: readonly string[];
  subject(table: T, data: RowData): Subject;
  /** One line describing the entry itself (its state after the change, or before a delete). */
  summary(table: T, data: RowData, i18n: I18n, names: Names): string;
  /** What the entry changed, as shown next to its badge ("club plan entry", "settings" …). */
  tableLabel(i18n: I18n, table: T, data: RowData, groupKind: (id: number) => GroupKind): string;
};

/**
 * The Core's kinds. A Student's own record is logged under `students` (its fields under
 * `student_id`, without Travel time). Memberships are logged under `group_members` (inserts and
 * deletes only, a change in place as both; `student_id`, `group_id` and `group_kind`, with the
 * student's id as the row id). Groups and Clubs themselves are logged under `groups`, which
 * History reads only for a deleted one's kind.
 */
export const coreHistory: HistoryDescriber<"students" | "group_members"> = {
  kinds: {
    students: { label: "history.kinds.students", tables: ["students"], student: true },
    memberships: { label: "history.kinds.memberships", tables: ["group_members"], student: true, group: true },
  },
  unlisted: ["groups"],
  subject(table, data) {
    switch (table) {
      case "students":
        return { type: "student", id: Number(data.student_id) };
      case "group_members":
        return { type: "membership", student: Number(data.student_id), group: Number(data.group_id), kind: membershipKind(data) };
      default:
        return unknownTable(table);
    }
  },
  summary(table, data, i18n, names) {
    const { t } = i18n;
    const value = (field: Field, v: unknown) => historyValue(i18n, names, field, v);
    const join = (parts: unknown[]) => parts.filter(Boolean).join(" · ");
    switch (table) {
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
  },
  tableLabel({ t }, table, data) {
    // Club Memberships share the group table.
    if (table === "group_members" && membershipKind(data) === "club") return t("history.clubMembership");
    return t(`history.tables.${table}`);
  },
};

/** The Core or a Module as History lists it: its id, its name, and how it describes its entries. */
export type HistorySource = { id: string; label: MessageKey; describer: HistoryDescriber };

/** What the Module, kind, student and Group filters choose; a missing Module or kind means all. */
export type HistoryFilter = { module?: string | null; kind?: string | null; student?: boolean; group?: boolean };

export type HistoryCatalog = ReturnType<typeof historyCatalog>;

/**
 * History over `sources` (the Core, then every Module), in that order. Each audited table and each
 * kind belongs to exactly one source; a second claim fails loudly.
 */
export function historyCatalog(sources: readonly HistorySource[]) {
  const kinds = new Map<string, HistoryKind & { module: string }>();
  const owners = new Map<string, HistorySource>();
  for (const source of sources) {
    const { describer } = source;
    for (const [key, kind] of Object.entries(describer.kinds)) {
      const other = kinds.get(key);
      if (other) throw new Error(`History kind "${key}" belongs to both ${other.module} and ${source.id}`);
      kinds.set(key, { ...kind, module: source.id });
    }
    for (const table of new Set([...Object.values(describer.kinds).flatMap((k) => k.tables), ...(describer.unlisted ?? [])])) {
      const other = owners.get(table);
      if (other) throw new Error(`Audited table "${table}" belongs to both ${other.id} and ${source.id}`);
      owners.set(table, source);
    }
  }
  const describerOf = (table: string) => owners.get(table)?.describer ?? unknownTable(table as never);
  const matching = ({ module, kind, student, group }: HistoryFilter) =>
    [...kinds].filter(
      ([key, k]) => (module == null || k.module === module) && (kind == null || key === kind) && (!student || k.student) && (!group || k.group),
    );

  return {
    /** The Module filter's options after All: the Core, then each Module in registry order. */
    modules: sources.map(({ id, label }) => ({ id, label })),
    /** The id of the Core or Module an audited table belongs to; undefined for one nobody claims. */
    moduleOf: (table: string): string | undefined => owners.get(table)?.id,
    /** The kind filter's options after All, in the Core's and then each Module's order. */
    kinds: (filter: Omit<HistoryFilter, "kind">): string[] => matching(filter).map(([key]) => key),
    kindLabel: (kind: string): MessageKey => kinds.get(kind)?.label ?? unknownKind(kind),
    /** The audited tables the entries matching `filter` are logged under. */
    tables: (filter: HistoryFilter): string[] => matching(filter).flatMap(([, k]) => k.tables),
    subject: (table: string, data: RowData): Subject => describerOf(table).subject(table, data),
    summary: (table: string, data: RowData, i18n: I18n, names: Names): string => describerOf(table).summary(table, data, i18n, names),
    tableLabel: (i18n: I18n, entry: HistoryEntry, groupKind: (id: number) => GroupKind): string =>
      describerOf(entry.table).tableLabel(i18n, entry.table, entry.after ?? entry.before ?? {}, groupKind),
  };
}

/** A Membership entry's kind, from its own snapshot (the audit trigger always writes it). */
export function membershipKind(data: RowData): GroupKind {
  if (!isGroupKind(data.group_kind)) throw new Error(`Membership entry without a Group kind: ${JSON.stringify(data)}`);
  return data.group_kind;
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

/** For a describer's switch over its tables: an entry of a table it doesn't know fails loudly. */
export function unknownTable(table: never): never {
  throw new Error(`History doesn't know the audited table "${String(table)}"`);
}

function unknownKind(kind: string): never {
  throw new Error(`History doesn't know the kind "${kind}"`);
}
