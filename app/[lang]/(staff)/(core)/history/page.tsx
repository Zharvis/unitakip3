import Link from "next/link";
import { Suspense } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import { getGroups } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { Badge, Card, Dot, Empty, PageHeader, btn } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";
import { KIND, isGroupKind, type GroupKind } from "@/lib/group-kind";
import {
  historyActionLabel,
  historyChanges,
  historyValue,
  membershipKind,
  type Action,
  type Field,
  type HistoryEntry,
  type Names,
  type RowData,
} from "@/lib/history";
import { history } from "@/modules/registry";

export const generateMetadata = pageTitle("history.title");

const PAGE_SIZE = 50;

const ACTION_TONE = { insert: "blue", update: "amber", delete: "red" } as const;

type Props = PageProps<"/[lang]/history">;

export default async function HistoryPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("history.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={10} />}>
        <History searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function History({ searchParams }: Pick<Props, "searchParams">) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const studentId = parseId(one(sp.student) ?? "");
  const groupId = studentId === null ? parseId(one(sp.group) ?? "") : null;
  // A student filter only matches student tables; a group filter matches its plans and its
  // Memberships (and offers no kinds). Settings belong to neither, so they only show without one.
  const subject = { student: studentId !== null, group: groupId !== null };
  // The Module filter offers the Core and each Module with something to list under the student or
  // group filter; the kind filter narrows within the chosen Module.
  const moduleTabs: (string | null)[] = [null, ...history.modules.map((m) => m.id).filter((id) => history.tables({ ...subject, module: id }).length > 0)];
  const moduleId = moduleTabs.find((m) => m !== null && m === one(sp.module)) ?? null;
  const kindTabs: (string | null)[] = [null, ...history.kinds({ module: moduleId, student: subject.student })];
  const kind = groupId !== null ? null : kindTabs.find((k) => k !== null && k === one(sp.kind)) ?? null;
  const tables = history.tables({ ...subject, module: moduleId, kind });
  const page = Math.max(1, Number.parseInt(one(sp.page) ?? "1", 10) || 1);

  const [{ supabase }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { t, f } = i18n;

  let query = supabase
    .from("audit_log")
    .select("id, table_name, action, actor_id, actor_email, changed_at, old_data, new_data")
    .order("changed_at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE); // one extra row tells us whether there's a next page
  // Other audited tables (e.g. Uni plan submissions) aren't shown here.
  query = query.in("table_name", tables);
  if (studentId !== null) query = query.or(`new_data->>student_id.eq.${studentId},old_data->>student_id.eq.${studentId}`);
  if (groupId !== null) query = query.or(`new_data->>group_id.eq.${groupId},old_data->>group_id.eq.${groupId}`);

  const { data } = check(await query);
  const hasNext = data.length > PAGE_SIZE;
  const rows = data.slice(0, PAGE_SIZE).map((r) => {
    const entry: HistoryEntry = {
      table: r.table_name,
      action: r.action as Action,
      before: r.old_data as RowData | null,
      after: r.new_data as RowData | null,
    };
    return { ...r, entry };
  });

  // Resolve every id mentioned in this page (and the filter target) in one query per table.
  const ids = (keys: Field[], extra?: number | null) => {
    const found = new Set<number>(extra != null ? [extra] : []);
    for (const { entry } of rows)
      for (const data of [entry.before, entry.after])
        for (const key of keys) if (typeof data?.[key] === "number") found.add(data[key] as number);
    return [...found];
  };
  const actorIds = [...new Set(rows.flatMap((r) => (r.actor_id ? [r.actor_id] : [])))];
  const byId = <T extends { id: number | string }>({ data }: { data: T[] }) => new Map<T["id"], T>(data.map((x) => [x.id, x]));
  const [students, groups, locations, seasons, actors] = await Promise.all([
    supabase.from("students").select("id, first_name, last_name").in("id", ids(["student_id"], studentId)).then(check).then(byId),
    // Every Group and Club, from the read the shell shares (a deleted one is missing, as before).
    getGroups(supabase).then((all) => new Map(all.map((g) => [g.id, g]))),
    supabase.from("locations").select("id, name").in("id", ids(["location_id"])).then(check).then(byId),
    supabase.from("seasons").select("id, name").in("id", ids(["season_id", "active_season_id"])).then(check).then(byId),
    supabase.from("profiles").select("id, full_name, email").in("id", actorIds).then(check).then(byId),
  ]);

  // A deleted Group or Club is gone from `groups`, but the audit log keeps its last row, so its
  // plan entries still read as Group or Club changes. (Groups deleted before that was logged have
  // no row and read as Groups.)
  // Membership entries carry their Group's or Club's kind themselves.
  const deletedKinds = new Map<number, GroupKind>();
  for (const { entry } of rows)
    if (entry.table === "group_members")
      for (const data of [entry.before, entry.after])
        if (data && !groups.has(Number(data.group_id))) deletedKinds.set(Number(data.group_id), membershipKind(data));
  // Likewise a deleted Student keeps the name from their record's delete entry. (Students deleted
  // before that was logged read as a deleted student.)
  const [deletedGroups, deletedStudents] = await Promise.all([
    lastDeleted(supabase, "groups", ids(["group_id"], groupId).filter((id) => !groups.has(id) && !deletedKinds.has(id))),
    lastDeleted(supabase, "students", ids(["student_id"], studentId).filter((id) => !students.has(id))),
  ]);
  for (const [id, data] of deletedGroups) if (isGroupKind(data.kind)) deletedKinds.set(id, data.kind);
  const kindOf = (id: number): GroupKind => groups.get(id)?.kind ?? deletedKinds.get(id) ?? "group";
  const deletedName = (id: number) => {
    const data = deletedStudents.get(id);
    return typeof data?.first_name === "string" && typeof data.last_name === "string"
      ? { first_name: data.first_name, last_name: data.last_name }
      : undefined;
  };

  const studentName = (id: number) => {
    const s = students.get(id) ?? deletedName(id);
    return s ? t("common.fullName", { first: s.first_name, last: s.last_name }) : t("history.deletedStudent", { id });
  };
  const groupName = (id: number) =>
    groups.get(id)?.name ?? t(kindOf(id) === "club" ? "history.deletedClub" : "history.deletedGroup", { id });
  const locationName = (id: number) => locations.get(id)?.name ?? t("history.deletedItem", { id });
  const seasonName = (id: number) => seasons.get(id)?.name ?? t("history.deletedItem", { id });

  const names: Names = { student: studentName, group: groupName, location: locationName, season: seasonName };
  const value = (field: Field, v: unknown) => historyValue(i18n, names, field, v);

  const filterName =
    studentId !== null ? studentName(studentId) : groupId !== null ? groupName(groupId) : null;
  const href = (over: { module?: string | null; kind?: string | null; page?: number }) => {
    const p = new URLSearchParams();
    if (studentId !== null) p.set("student", String(studentId));
    if (groupId !== null) p.set("group", String(groupId));
    const m = "module" in over ? over.module : moduleId;
    if (m) p.set("module", m);
    // Choosing another Module clears the kind, which may not be in it.
    const k = "kind" in over ? over.kind : "module" in over ? null : kind;
    if (k && groupId === null) p.set("kind", k);
    const pg = over.page ?? 1;
    if (pg > 1) p.set("page", String(pg));
    const qs = p.toString();
    return qs ? `/history?${qs}` : "/history";
  };

  // Group rows under one heading per facility-local day.
  const days: { day: string; rows: typeof rows }[] = [];
  for (const r of rows) {
    const day = f.date(r.changed_at);
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1)!.rows.push(r);
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-mute">{t("history.note")}</p>

      <div className="flex flex-wrap items-center gap-2">
        {filterName && (
          <span className="inline-flex items-center gap-1 rounded-[0.75rem] bg-sunken py-1 ps-2.5 pe-1 text-sm">
            {t(
              studentId !== null ? "history.forStudent" : kindOf(groupId!) === "club" ? "history.forClub" : "history.forGroup",
              { name: filterName },
            )}
            <Link href="/history" className={`${btn.ghost} !px-1 !py-0.5`} title={t("history.clearFilter")}>
              <X aria-hidden />
            </Link>
          </span>
        )}
        <nav className="flex flex-wrap gap-1 text-sm" aria-label={t("history.moduleFilterLabel")}>
          {moduleTabs.map((m) => (
            <Link
              key={m ?? "all"}
              href={href({ module: m })}
              aria-current={m === moduleId ? "page" : undefined}
              className={m === moduleId ? btn.primary : btn.ghost}
            >
              {t(m ? history.modules.find((x) => x.id === m)!.label : "history.modules.all")}
            </Link>
          ))}
        </nav>
        {groupId === null && (
          <nav className="flex flex-wrap gap-1 text-sm" aria-label={t("history.filterLabel")}>
            {kindTabs.map((k) => (
              <Link
                key={k ?? "all"}
                href={href({ kind: k })}
                aria-current={k === kind ? "page" : undefined}
                className={k === kind ? btn.primary : btn.ghost}
              >
                {t(k ? history.kindLabel(k) : "history.kinds.all")}
              </Link>
            ))}
          </nav>
        )}
      </div>

      {rows.length === 0 ? (
        <Empty>{page > 1 ? t("history.noMore") : t("history.empty")}</Empty>
      ) : (
        days.map(({ day, rows }) => (
          <Card key={day} title={day}>
            <ul className="flex flex-col divide-y divide-line text-sm">
              {rows.map((r) => {
                const { entry } = r;
                const snapshot = entry.after ?? entry.before ?? {};
                const actor = r.actor_id ? actors.get(r.actor_id) : undefined;
                const who = actor?.full_name || actor?.email || r.actor_email || t("history.system");
                const changes = historyChanges(entry);
                return (
                  <li key={r.id} className="flex flex-col gap-1 py-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-xs tabular-nums text-mute" title={f.dateTime(r.changed_at)}>
                        {f.time(r.changed_at)}
                      </span>
                      <span className="font-medium">{who}</span>
                      <Badge tone={ACTION_TONE[entry.action]}>{historyActionLabel(i18n, entry)}</Badge>
                      <span className="text-mute">{history.tableLabel(i18n, entry, kindOf)}</span>
                      <Subject table={entry.table} data={snapshot} studentName={studentName} groupName={groupName} students={students} groups={groups} />
                    </div>
                    <p className="text-mute">
                      {history.summary(entry.table, snapshot, i18n, names)}
                    </p>
                    {changes.length > 0 && (
                      <ul className="flex flex-col gap-0.5 text-xs">
                        {changes.map((k) => (
                          <li key={k} className="flex flex-wrap items-center gap-1">
                            <span className="text-mute">{t(`history.fields.${k}`)}:</span>
                            <span className="line-through decoration-faint">{value(k, entry.before![k])}</span>
                            <ArrowRight className="size-3 rtl:rotate-180" aria-label={t("history.changedTo")} />
                            <span className="font-medium">{value(k, entry.after![k])}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        ))
      )}

      {(page > 1 || hasNext) && (
        <div className="flex justify-between gap-3">
          {page > 1 ? (
            <Link href={href({ page: page - 1 })} className={btn.secondary}>
              <ArrowLeft aria-hidden className="rtl:rotate-180" />
              {t("history.newer")}
            </Link>
          ) : (
            <span />
          )}
          {hasNext && (
            <Link href={href({ page: page + 1 })} className={btn.secondary}>
              {t("history.older")}
              <ArrowRight aria-hidden className="rtl:rotate-180" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Link to the student, Group or Club the change belongs to, or to both for a Membership (plain
 * text once it's been deleted; nothing for settings).
 */
/**
 * The last snapshot before a delete, per id, of rows in an audited table that are gone now (a
 * deleted Group's kind, a deleted Student's name). Ids deleted before that was logged are missing.
 */
async function lastDeleted(supabase: SupabaseClient<Database>, table: "groups" | "students", ids: number[]) {
  const found = new Map<number, RowData>();
  if (ids.length === 0) return found;
  const { data } = check(
    await supabase
      .from("audit_log")
      .select("row_id, old_data")
      .eq("table_name", table)
      .eq("action", "delete")
      .in("row_id", ids)
      .order("changed_at"),
  );
  for (const r of data) if (r.old_data) found.set(r.row_id, r.old_data as RowData);
  return found;
}

function Subject({
  table,
  data,
  studentName,
  groupName,
  students,
  groups,
}: {
  table: string;
  data: RowData;
  studentName: (id: number) => string;
  groupName: (id: number) => string;
  students: Map<number, unknown>;
  groups: Map<number, { name: string; color: string | null; kind: GroupKind }>;
}) {
  const subject = history.subject(table, data);
  if (subject === null) return null;
  const groupLink = (id: number) => {
    const g = groups.get(id);
    return g ? (
      <Link href={`${KIND[g.kind].path}/${id}`} className="inline-flex items-center gap-1 hover:underline">
        <Dot color={g.color} />
        {g.name}
      </Link>
    ) : (
      <span>{groupName(id)}</span>
    );
  };
  const studentLink = (id: number) =>
    students.has(id) ? (
      <Link href={`/students/${id}`} className="hover:underline">
        {studentName(id)}
      </Link>
    ) : (
      <span>{studentName(id)}</span>
    );
  if (subject.type === "membership")
    return (
      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
        {studentLink(subject.student)}
        {groupLink(subject.group)}
      </span>
    );
  const { id } = subject;
  if (subject.type === "group") return groupLink(id);
  return studentLink(id);
}
