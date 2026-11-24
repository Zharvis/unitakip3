// History (app/[lang]/(staff)/(core)/history): which audit_log tables it lists, under which Module,
// and how an entry reads. This file holds the generic machinery and the Core's own kinds (Students,
// Memberships) and fields; each Module describes its kinds, fields and the names they mention
// through its registry entry, and the registry joins them all (`historyCatalog`) for the History
// page. The Core names no Module's fields.
import type { I18n, MessageKey } from "@/lib/i18n/core";
import { isGroupKind, type GroupKind } from "@/lib/group-kind";
import type { Supabase } from "@/lib/supabase";

export type Action = "insert" | "update" | "delete";

/** A snapshot from `old_data` / `new_data`. */
export type RowData = Record<string, unknown>;

/** One audit_log entry as History reads it: its table, action and snapshots before and after. */
export type HistoryEntry = { table: string; action: Action; before: RowData | null; after: RowData | null };

/** A display name for an id an entry mentions (a deleted one's included). */
export type Lookup = (id: number) => string;

/** The names the Core knows: Students, and Groups and Clubs. The History page loads them. */
export type Names = { student: Lookup; group: Lookup };

/** The Core's names together with every Module's own (each describer's `names`). */
export type HistoryNames = Names & Record<string, Lookup>;

/** A field listed in "what changed": its label and how its value reads. */
export type HistoryField<N = object> = {
  label: MessageKey;
  /** How a missing value reads when it is a state of its own (a setting left unset …); else a dash. */
  none?: MessageKey;
  /** How a present value reads; as is when left out. */
  read?(v: unknown, i18n: I18n, names: Names & N): string;
};

/** Fields in display order. Bookkeeping columns (updated_at …) are left out. */
export type HistoryFields<N = object> = Record<string, HistoryField<N>>;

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

/**
 * How the Core or a Module describes the audit entries of the tables it owns. `N` is the names it
 * loads itself (`names`) on top of the Core's.
 */
export type HistoryDescriber<T extends string = string, N extends object = object> = {
  /** The kind filter's values, in display order. Keys are unique across the Core and every Module. */
  kinds: Record<string, HistoryKind<T>>;
  /** Audited tables it owns that History doesn't list; they still belong to it. */
  unlisted?: readonly string[];
  /**
   * The fields of its tables that "what changed" lists. Its entries also list the Core's fields
   * (a Student, a Group), which come first.
   */
  fields: HistoryFields<N>;
  /** Loads the names its entries mention beyond the Core's, for the `entries` shown. */
  names?(supabase: Supabase, entries: readonly HistoryEntry[], i18n: I18n): Promise<N>;
  subject(table: T, data: RowData): Subject;
  /** One line describing the entry itself (its state after the change, or before a delete). */
  summary(table: T, data: RowData, i18n: I18n, names: Names & N): string;
  /** What the entry changed, as shown next to its badge ("club plan entry", "settings" …). */
  tableLabel(i18n: I18n, table: T, data: RowData, groupKind: (id: number) => GroupKind): string;
};

/** A field's value as shown to the user, by its entry in `fields`. */
export function readField<N>(fields: HistoryFields<N>, field: string, v: unknown, i18n: I18n, names: Names & N): string {
  const spec = fields[field];
  if (v === null || v === undefined) return spec?.none ? i18n.t(spec.none) : "—";
  if (v === "") return "—";
  return spec?.read ? spec.read(v, i18n, names) : String(v);
}

/** `readField` over `fields` for one summary: `(field, value) => text`. */
export function fieldReader<N>(fields: HistoryFields<N>, i18n: I18n, names: Names & N) {
  return (field: string & keyof typeof fields, v: unknown) => readField(fields, field, v, i18n, names);
}

/** A summary's parts that are there, as one line. */
export function joinSummary(parts: unknown[]): string {
  return parts.filter(Boolean).join(" · ");
}

/** The numeric ids `entries` mention under `fields`, before or after the change, each once. */
export function mentionedIds(entries: readonly HistoryEntry[], fields: readonly string[]): number[] {
  const found = new Set<number>();
  for (const { before, after } of entries)
    for (const data of [before, after]) for (const key of fields) if (typeof data?.[key] === "number") found.add(data[key] as number);
  return [...found];
}

/** Looks up `id` in `names`, else the fallback for a deleted row. */
export const lookupOr =
  (names: ReadonlyMap<number, { name: string }>, { t }: I18n): Lookup =>
  (id) =>
    names.get(id)?.name ?? t("history.deletedItem", { id });

/** The `fields` that `entry` changed, in their order; none for an added or removed entry. */
function changedFields({ action, before, after }: HistoryEntry, fields: readonly string[]): string[] {
  if (action !== "update" || !before || !after) return [];
  return fields.filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
}

const coreFields = {
  student_id: { label: "history.fields.student_id", read: (v, _, names) => names.student(Number(v)) },
  first_name: { label: "history.fields.first_name" },
  last_name: { label: "history.fields.last_name" },
  is_active: { label: "history.fields.is_active", read: (v, { t }) => t(v ? "history.active" : "history.inactive") },
  outside_paused: { label: "history.fields.outside_paused", read: (v, { t }) => t(v ? "history.on" : "history.off") },
  notes: { label: "history.fields.notes" },
  group_id: { label: "history.fields.group_id", read: (v, _, names) => names.group(Number(v)) },
} satisfies HistoryFields;

/**
 * The Core's kinds. A Student's own record is logged under `students` (its fields under
 * `student_id`, without Travel time). Memberships are logged under `group_members` (inserts and
 * deletes only, a change in place as both; `student_id`, `group_id` and `group_kind`, with the
 * student's id as the row id). Groups and Clubs themselves are logged under `groups`, which
 * History reads only for a deleted one's kind.
 */
export const coreHistory: HistoryDescriber<"students" | "group_members", object> = {
  kinds: {
    students: { label: "history.kinds.students", tables: ["students"], student: true },
    memberships: { label: "history.kinds.memberships", tables: ["group_members"], student: true, group: true },
  },
  unlisted: ["groups"],
  fields: coreFields,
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
    const value = fieldReader(coreFields, i18n, names);
    switch (table) {
      case "students":
        // From the snapshot, so a deleted Student's entries keep their name.
        return joinSummary([
          t("common.fullName", { first: String(data.first_name), last: String(data.last_name) }),
          data.is_active === false && t("history.inactive"),
          data.outside_paused === true && t("history.planPaused"),
        ]);
      case "group_members":
        return joinSummary([
          value("student_id", data.student_id),
          `${t(`history.membership.${membershipKind(data)}`)}: ${value("group_id", data.group_id)}`,
        ]);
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
 * History over the Core and then every Module in `modules`, in that order. Each audited table and
 * each kind belongs to exactly one source; a second claim fails loudly, as does a name two
 * sources both load.
 */
export function historyCatalog(core: HistorySource, modules: readonly HistorySource[]) {
  const sources = [core, ...modules];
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
  const ownerOf = (table: string) => owners.get(table) ?? unknownTable(table as never);
  const describerOf = (table: string) => ownerOf(table).describer;
  /** The fields an entry of `table` lists: the Core's, then its owner's. */
  const fieldsOf = (table: string): HistoryFields => {
    const owner = ownerOf(table);
    return owner === core ? core.describer.fields : { ...core.describer.fields, ...owner.describer.fields };
  };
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
    /**
     * Every Module's names for the ids `entries` mention, loaded in parallel; the History page
     * adds the Core's (`Names`) to them.
     */
    async names(supabase: Supabase, entries: readonly HistoryEntry[], i18n: I18n): Promise<Record<string, Lookup>> {
      const loaded = await Promise.all(sources.map(async (s) => [s.id, (await s.describer.names?.(supabase, entries, i18n)) ?? {}] as const));
      const all: Record<string, Lookup> = {};
      const loader = new Map<string, string>();
      for (const [id, names] of loaded)
        for (const [key, lookup] of Object.entries(names as Record<string, Lookup>)) {
          const other = loader.get(key);
          if (other) throw new Error(`History names "${key}" are loaded by both ${other} and ${id}`);
          loader.set(key, id);
          all[key] = lookup;
        }
      return all;
    },
    subject: (table: string, data: RowData): Subject => describerOf(table).subject(table, data),
    summary: (table: string, data: RowData, i18n: I18n, names: HistoryNames): string => describerOf(table).summary(table, data, i18n, names),
    tableLabel: (i18n: I18n, entry: HistoryEntry, groupKind: (id: number) => GroupKind): string =>
      describerOf(entry.table).tableLabel(i18n, entry.table, entry.after ?? entry.before ?? {}, groupKind),
    /** The fields an update changed, in display order; none for an added or removed entry. */
    changes: (entry: HistoryEntry): string[] => changedFields(entry, Object.keys(fieldsOf(entry.table))),
    fieldLabel: (table: string, field: string): MessageKey => fieldsOf(table)[field]?.label ?? unknownField(table, field),
    /** One field's value of an entry of `table`, as shown to the user. */
    value: (i18n: I18n, names: HistoryNames, table: string, field: string, v: unknown): string =>
      readField(fieldsOf(table), field, v, i18n, names),
  };
}

/** A Membership entry's kind, from its own snapshot (the audit trigger always writes it). */
export function membershipKind(data: RowData): GroupKind {
  if (!isGroupKind(data.group_kind)) throw new Error(`Membership entry without a Group kind: ${JSON.stringify(data)}`);
  return data.group_kind;
}

/**
 * The entry's action as shown in its badge. An update to a Student's own record that changed one
 * thing says what it was (paused, resumed, deactivated, reactivated, renamed, notes changed);
 * anything else says added, changed or removed.
 */
export function historyActionLabel({ t }: I18n, entry: HistoryEntry): string {
  const { table, action, after } = entry;
  if (table === "students" && after) {
    const changed = changedFields(entry, Object.keys(coreFields));
    const changedOnly = (...fields: (keyof typeof coreFields)[]) =>
      changed.length > 0 && changed.every((field) => (fields as string[]).includes(field));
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

function unknownField(table: string, field: string): never {
  throw new Error(`History doesn't know the field "${field}" of "${table}"`);
}
