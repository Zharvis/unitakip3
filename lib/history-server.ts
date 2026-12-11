// Core History server-only read module: queries audit_log under RLS, normalizes and clamps
// filters against the History catalog, resolves live and deleted Student/Group/Club names, actor
// profiles and each Module's own names, and formats entries ready for HistoryPage and tests.
import "server-only";
import { check, parsePublicId } from "@/lib/action";
import { getGroups } from "@/lib/groups";
import type { GroupKind } from "@/lib/group-kind";
import {
  groupHistoryLookups,
  mentionedIds,
  type Action,
  type HistoryCatalog,
  type HistoryEntry,
  type HistoryNames,
  type RowData,
} from "@/lib/history";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase } from "@/lib/supabase";

export const HISTORY_PAGE_SIZE = 50;

export type HistoryQuery = {
  studentId?: number | null;
  studentPublicId?: string | null;
  groupId?: number | null;
  groupPublicId?: string | null;
  module?: string | null;
  kind?: string | null;
  page?: number;
  pageSize?: number;
};

export type ResolvedHistoryFilter = {
  studentId: number | null;
  studentPublicId: string | null;
  groupId: number | null;
  groupPublicId: string | null;
  module: string | null;
  kind: string | null;
  page: number;
};

export type HistoryTarget =
  | { type: "student"; id: number; name: string }
  | { type: "group" | "club"; id: number; name: string };

export type HistoryStudentRef = {
  id: number;
  publicId: string | null;
  name: string;
  live: boolean;
};

export type HistoryGroupRef = {
  id: number;
  publicId: string | null;
  name: string;
  kind: GroupKind;
  color: string | null;
  live: boolean;
};

export type HistoryItemSubject =
  | { type: "student"; student: HistoryStudentRef }
  | { type: "group"; group: HistoryGroupRef }
  | { type: "membership"; student: HistoryStudentRef; group: HistoryGroupRef };

export type HistoryFieldChange = {
  field: string;
  label: string;
  before: string;
  after: string;
};

export type HistoryItem = {
  id: number;
  rowId: number;
  table: string;
  action: Action;
  changedAt: string;
  actorId: string | null;
  actor: string;
  actionLabel: string;
  tableLabel: string;
  summary: string;
  changes: readonly HistoryFieldChange[];
  subject: HistoryItemSubject | null;
};

export type HistoryPageResult = {
  filter: ResolvedHistoryFilter;
  target: HistoryTarget | null;
  moduleTabs: readonly (string | null)[];
  kindTabs: readonly (string | null)[];
  items: readonly HistoryItem[];
  hasNext: boolean;
};

/**
 * Reads one page of History entries newest first (`changed_at desc, id desc`) through the caller's
 * RLS-scoped Supabase client, resolving all names, actors, diffs, subjects and filter tabs.
 */
export async function readHistory(
  supabase: Supabase,
  catalog: HistoryCatalog,
  i18n: I18n,
  query: HistoryQuery = {},
): Promise<HistoryPageResult> {
  const { t } = i18n;
  let studentId = query.studentId ?? null;
  let resolvedStudentPublicId: string | null = null;
  if (query.studentPublicId !== undefined) {
    const parsed = parsePublicId(query.studentPublicId);
    if (parsed !== null) {
      const { data } = check(
        await supabase.from("students").select("id, public_id").eq("public_id", parsed).maybeSingle(),
      );
      studentId = data?.id ?? null;
      resolvedStudentPublicId = data?.public_id ?? null;
    } else {
      studentId = null;
    }
  }
  let groupId = studentId === null ? (query.groupId ?? null) : null;
  let resolvedGroupPublicId: string | null = null;
  if (studentId === null && query.groupPublicId !== undefined) {
    const parsedGroup = parsePublicId(query.groupPublicId);
    if (parsedGroup !== null) {
      const matched = (await getGroups(supabase)).find((g) => g.publicId === parsedGroup);
      groupId = matched?.id ?? null;
      resolvedGroupPublicId = matched?.publicId ?? null;
    } else {
      groupId = null;
    }
  }
  // A student filter only matches student tables; a group filter matches its plans, Announcements
  // and Memberships (and offers no kinds). Settings belong to neither, so they only show without one.
  const subject = { student: studentId !== null, group: groupId !== null };
  // The Module filter offers the Core and each Module with something to list under the student or
  // group filter; the kind filter narrows within the chosen Module.
  const moduleTabs: (string | null)[] = [
    null,
    ...catalog.modules.map((m) => m.id).filter((id) => catalog.tables({ ...subject, module: id }).length > 0),
  ];
  const moduleId = moduleTabs.find((m) => m !== null && m === query.module) ?? null;
  const kindTabs: (string | null)[] =
    groupId !== null ? [] : [null, ...catalog.kinds({ module: moduleId, student: subject.student })];
  const kind = groupId !== null ? null : (kindTabs.find((k) => k !== null && k === query.kind) ?? null);
  const tables = catalog.tables({ ...subject, module: moduleId, kind });
  const page = Number.isInteger(query.page) && (query.page ?? 0) >= 1 ? query.page! : 1;
  const pageSize = Number.isInteger(query.pageSize) && (query.pageSize ?? 0) >= 1 ? query.pageSize! : HISTORY_PAGE_SIZE;

  const filter: ResolvedHistoryFilter = {
    studentId,
    studentPublicId: resolvedStudentPublicId,
    groupId,
    groupPublicId: resolvedGroupPublicId,
    module: moduleId,
    kind,
    page,
  };

  let rawRows: {
    id: number;
    row_id: number;
    table_name: string;
    action: string;
    actor_id: string | null;
    actor_email: string | null;
    changed_at: string;
    old_data: unknown;
    new_data: unknown;
  }[] = [];

  if (tables.length > 0) {
    let dbQuery = supabase
      .from("audit_log")
      .select("id, row_id, table_name, action, actor_id, actor_email, changed_at, old_data, new_data")
      .order("changed_at", { ascending: false })
      .order("id", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize); // one extra row tells us whether there's a next page
    // Other audited tables (e.g. Uni plan submissions) aren't shown here.
    dbQuery = dbQuery.in("table_name", tables);
    if (studentId !== null) dbQuery = dbQuery.or(`new_data->>student_id.eq.${studentId},old_data->>student_id.eq.${studentId}`);
    if (groupId !== null) dbQuery = dbQuery.or(`new_data->>group_id.eq.${groupId},old_data->>group_id.eq.${groupId}`);
    rawRows = check(await dbQuery).data;
  }

  const hasNext = rawRows.length > pageSize;
  const rows = rawRows.slice(0, pageSize).map((r) => {
    const entry: HistoryEntry = {
      table: r.table_name,
      action: r.action as Action,
      before: r.old_data as RowData | null,
      after: r.new_data as RowData | null,
    };
    return { ...r, entry };
  });

  // Resolve every Student and Group id mentioned in this page (and the filter target) in one query
  // per table; each Module loads the names its own entries mention.
  const entries = rows.map((r) => r.entry);
  const ids = (key: string, extra: number | null) => [
    ...new Set([...(extra !== null ? [extra] : []), ...mentionedIds(entries, [key])]),
  ];
  const studentIds = ids("student_id", studentId);
  const groupIds = ids("group_id", groupId);
  const actorIds = [...new Set(rows.flatMap((r) => (r.actor_id ? [r.actor_id] : [])))];
  const byId = <T extends { id: number | string }>({ data }: { data: T[] }) => new Map<T["id"], T>(data.map((x) => [x.id, x]));

  const [students, groups, moduleNames, actors] = await Promise.all([
    studentIds.length > 0
      ? supabase.from("students").select("id, public_id, first_name, last_name").in("id", studentIds).then(check).then(byId)
      : Promise.resolve(new Map<number, { id: number; public_id: string; first_name: string; last_name: string }>()),
    groupIds.length > 0
      ? getGroups(supabase).then((all) => new Map(all.map((g) => [g.id, g])))
      : Promise.resolve(new Map<number, { id: number; publicId: string; name: string; color: string | null; kind: GroupKind }>()),
    entries.length > 0 ? catalog.names(supabase, entries, i18n) : Promise.resolve({}),
    actorIds.length > 0
      ? supabase.from("profiles").select("id, full_name, email").in("id", actorIds).then(check).then(byId)
      : Promise.resolve(new Map<string, { id: string; full_name: string | null; email: string | null }>()),
  ]);

  // A deleted Group or Club is gone from `groups`, but the audit log keeps its last row (and
  // Announcement snapshots carry its name and kind too), so its entries still read with the right
  // name and kind. (Groups deleted before that was logged fall back to a deleted Group/Club label.)
  // Likewise a deleted Student keeps the name from their record's delete entry.
  const [deletedGroups, deletedStudents] = await Promise.all([
    lastDeleted(supabase, "groups", groupIds.filter((id) => !groups.has(id))),
    lastDeleted(supabase, "students", studentIds.filter((id) => !students.has(id))),
  ]);

  const { groupKind, groupName } = groupHistoryLookups(groups, deletedGroups, entries, i18n);
  const deletedStudentName = (id: number) => {
    const data = deletedStudents.get(id);
    return typeof data?.first_name === "string" && typeof data.last_name === "string"
      ? { first_name: data.first_name, last_name: data.last_name }
      : undefined;
  };
  const studentName = (id: number) => {
    const s = students.get(id) ?? deletedStudentName(id);
    return s ? t("common.fullName", { first: s.first_name, last: s.last_name }) : t("history.deletedStudent", { id });
  };
  const names: HistoryNames = { ...moduleNames, student: studentName, group: groupName };

  if (studentId !== null && filter.studentPublicId === null) {
    filter.studentPublicId = students.get(studentId)?.public_id ?? null;
  }
  if (groupId !== null && filter.groupPublicId === null) {
    filter.groupPublicId = groups.get(groupId)?.publicId ?? null;
  }

  const studentRef = (id: number): HistoryStudentRef => ({
    id,
    publicId: students.get(id)?.public_id ?? null,
    name: studentName(id),
    live: students.has(id),
  });
  const groupRef = (id: number): HistoryGroupRef => {
    const g = groups.get(id);
    return g
      ? { id, publicId: g.publicId, name: g.name, kind: g.kind, color: g.color, live: true }
      : { id, publicId: null, name: groupName(id), kind: groupKind(id), color: null, live: false };
  };
  const resolveSubject = (table: string, snapshot: RowData): HistoryItemSubject | null => {
    const raw = catalog.subject(table, snapshot);
    if (raw === null) return null;
    if (raw.type === "membership") return { type: "membership", student: studentRef(raw.student), group: groupRef(raw.group) };
    if (raw.type === "group") return { type: "group", group: groupRef(raw.id) };
    return { type: "student", student: studentRef(raw.id) };
  };

  const target: HistoryTarget | null =
    studentId !== null
      ? { type: "student", id: studentId, name: studentName(studentId) }
      : groupId !== null
        ? { type: groupKind(groupId), id: groupId, name: groupName(groupId) }
        : null;

  const items: HistoryItem[] = rows.map((r) => {
    const { entry } = r;
    const snapshot = entry.after ?? entry.before ?? {};
    const profile = r.actor_id ? actors.get(r.actor_id) : undefined;
    const actor = profile?.full_name || profile?.email || r.actor_email || t("history.system");
    const changes: HistoryFieldChange[] = catalog.changes(entry).map((field) => ({
      field,
      label: t(catalog.fieldLabel(entry.table, field)),
      before: catalog.value(i18n, names, entry.table, field, entry.before![field]),
      after: catalog.value(i18n, names, entry.table, field, entry.after![field]),
    }));

    return {
      id: r.id,
      rowId: r.row_id,
      table: entry.table,
      action: entry.action,
      changedAt: r.changed_at,
      actorId: r.actor_id,
      actor,
      actionLabel: catalog.actionLabel(i18n, entry),
      tableLabel: catalog.tableLabel(i18n, entry, groupKind),
      summary: catalog.summary(entry.table, snapshot, i18n, names),
      changes,
      subject: resolveSubject(entry.table, snapshot),
    };
  });

  return { filter, target, moduleTabs, kindTabs, items, hasNext };
}

/**
 * The last snapshot before a delete, per id, of rows in an audited table that are gone now (a
 * deleted Group's kind, a deleted Student's name). Ids deleted before that was logged are missing.
 */
async function lastDeleted(supabase: Supabase, table: "groups" | "students", ids: number[]) {
  const found = new Map<number, RowData>();
  if (ids.length === 0) return found;
  const { data } = check(
    await supabase
      .from("audit_log")
      .select("row_id, old_data")
      .eq("table_name", table)
      .eq("action", "delete")
      .in("row_id", ids)
      .order("changed_at")
      .order("id"),
  );
  for (const r of data) if (r.old_data) found.set(r.row_id, r.old_data as RowData);
  return found;
}
