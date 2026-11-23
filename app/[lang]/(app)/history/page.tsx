import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getGroups } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import type { I18n } from "@/lib/i18n/core";
import { Badge, Card, Dot, Empty, PageHeader, btn } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";
import { KIND, isGroupKind, type GroupKind } from "@/lib/group-kind";

export const generateMetadata = pageTitle("history.title");

const PAGE_SIZE = 50;

/**
 * URL value of the kind filter -> audited tables. Travel times are logged under `students` (only
 * `student_id` and `travel_minutes`) and listed with the Uni plans.
 */
const KINDS = {
  exceptions: ["student_exceptions"],
  uni: ["student_schedule_entries", "students"],
  group: ["group_schedule_entries"],
} as const;
type Kind = keyof typeof KINDS;
type Table = (typeof KINDS)[Kind][number];
type Action = "insert" | "update" | "delete";

const ACTION_TONE = { insert: "blue", update: "amber", delete: "red" } as const;

/** Fields shown in the "what changed" list, in display order. Bookkeeping columns (updated_at …) are left out. */
const FIELDS = [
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
] as const;
type Field = (typeof FIELDS)[number];

type RowData = Record<string, unknown>;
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
  const kindParam = one(sp.kind);
  // A student filter only matches student tables; a group filter only matches group plans.
  const kind: Kind | null =
    groupId !== null ? "group" : kindParam && kindParam in KINDS && !(studentId !== null && kindParam === "group") ? (kindParam as Kind) : null;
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
  query = query.in("table_name", kind ? KINDS[kind] : Object.values(KINDS).flat());
  if (studentId !== null) query = query.or(`new_data->>student_id.eq.${studentId},old_data->>student_id.eq.${studentId}`);
  if (groupId !== null) query = query.or(`new_data->>group_id.eq.${groupId},old_data->>group_id.eq.${groupId}`);

  const { data } = check(await query);
  const hasNext = data.length > PAGE_SIZE;
  const rows = data.slice(0, PAGE_SIZE).map((r) => ({
    ...r,
    table: r.table_name as Table,
    action: r.action as Action,
    old: r.old_data as RowData | null,
    new: r.new_data as RowData | null,
  }));

  // Resolve every id mentioned in this page (and the filter target) in one query per table.
  const ids = (key: string, extra?: number | null) => {
    const set = new Set<number>(extra != null ? [extra] : []);
    for (const r of rows) for (const d of [r.old, r.new]) if (typeof d?.[key] === "number") set.add(d[key] as number);
    return [...set];
  };
  const actorIds = [...new Set(rows.flatMap((r) => (r.actor_id ? [r.actor_id] : [])))];
  const byId = <T extends { id: number | string }>({ data }: { data: T[] }) => new Map<T["id"], T>(data.map((x) => [x.id, x]));
  const [students, groups, locations, seasons, actors] = await Promise.all([
    supabase.from("students").select("id, first_name, last_name").in("id", ids("student_id", studentId)).then(check).then(byId),
    // Every Group and Club, from the read the shell shares (a deleted one is missing, as before).
    getGroups(supabase).then((all) => new Map(all.map((g) => [g.id, g]))),
    supabase.from("locations").select("id, name").in("id", ids("location_id")).then(check).then(byId),
    supabase.from("seasons").select("id, name").in("id", ids("season_id")).then(check).then(byId),
    supabase.from("profiles").select("id, full_name, email").in("id", actorIds).then(check).then(byId),
  ]);

  // A deleted Group or Club is gone from `groups`, but the audit log keeps its last row, so its
  // plan entries still read as Group or Club changes. (Groups deleted before that was logged have
  // no row and read as Groups.)
  const gone = ids("group_id", groupId).filter((id) => !groups.has(id));
  const deletedKinds = new Map<number, GroupKind>();
  if (gone.length) {
    const { data: deleted } = check(
      await supabase.from("audit_log").select("row_id, old_data").eq("table_name", "groups").eq("action", "delete").in("row_id", gone),
    );
    for (const r of deleted) {
      const kind = (r.old_data as RowData | null)?.kind;
      if (isGroupKind(kind)) deletedKinds.set(r.row_id, kind);
    }
  }
  const kindOf = (id: number): GroupKind => groups.get(id)?.kind ?? deletedKinds.get(id) ?? "group";

  const studentName = (id: number) => {
    const s = students.get(id);
    return s ? t("common.fullName", { first: s.first_name, last: s.last_name }) : t("history.deletedStudent", { id });
  };
  const groupName = (id: number) =>
    groups.get(id)?.name ?? t(kindOf(id) === "club" ? "history.deletedClub" : "history.deletedGroup", { id });
  const locationName = (id: number) => locations.get(id)?.name ?? t("history.deletedItem", { id });
  const seasonName = (id: number) => seasons.get(id)?.name ?? t("history.deletedItem", { id });

  const value = (field: Field, v: unknown): string => {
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
        return locationName(Number(v));
      case "season_id":
        return seasonName(Number(v));
      case "student_id":
        return studentName(Number(v));
      case "group_id":
        return groupName(Number(v));
      case "travel_minutes":
        return t("students.travelTime.minutes", { minutes: Number(v) });
      default:
        return String(v);
    }
  };

  const filterName =
    studentId !== null ? studentName(studentId) : groupId !== null ? groupName(groupId) : null;
  const href = (over: { kind?: Kind | null; page?: number }) => {
    const p = new URLSearchParams();
    if (studentId !== null) p.set("student", String(studentId));
    if (groupId !== null) p.set("group", String(groupId));
    const k = "kind" in over ? over.kind : kind;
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

  const kindTabs: (Kind | null)[] = studentId !== null ? [null, "exceptions", "uni"] : [null, "exceptions", "uni", "group"];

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
        {groupId === null && (
          <nav className="flex flex-wrap gap-1 text-sm" aria-label={t("history.filterLabel")}>
            {kindTabs.map((k) => (
              <Link
                key={k ?? "all"}
                href={href({ kind: k })}
                aria-current={k === kind ? "page" : undefined}
                className={k === kind ? btn.primary : btn.ghost}
              >
                {t(k ? `history.kinds.${k}` : "history.kinds.all")}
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
                const d = (r.new ?? r.old ?? {}) as RowData;
                const actor = r.actor_id ? actors.get(r.actor_id) : undefined;
                const who = actor?.full_name || actor?.email || r.actor_email || t("history.system");
                const changes =
                  r.action === "update" && r.old && r.new
                    ? FIELDS.filter((k) => JSON.stringify(r.old![k]) !== JSON.stringify(r.new![k]))
                    : [];
                return (
                  <li key={r.id} className="flex flex-col gap-1 py-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-xs tabular-nums text-mute" title={f.dateTime(r.changed_at)}>
                        {f.time(r.changed_at)}
                      </span>
                      <span className="font-medium">{who}</span>
                      <Badge tone={ACTION_TONE[r.action]}>{t(`history.actions.${r.action}`)}</Badge>
                      <span className="text-mute">
                        {/* Club plan entries share the group table. */}
                        {r.table === "group_schedule_entries" && kindOf(Number(d.group_id)) === "club"
                          ? t("history.clubEntry")
                          : t(`history.tables.${r.table}`)}
                      </span>
                      <Subject table={r.table} d={d} studentName={studentName} groupName={groupName} students={students} groups={groups} />
                    </div>
                    <p className="text-mute">
                      <Summary table={r.table} d={d} value={value} i18n={i18n} seasonName={seasonName} />
                    </p>
                    {changes.length > 0 && (
                      <ul className="flex flex-col gap-0.5 text-xs">
                        {changes.map((k) => (
                          <li key={k} className="flex flex-wrap items-center gap-1">
                            <span className="text-mute">{t(`history.fields.${k}`)}:</span>
                            <span className="line-through decoration-faint">{value(k, r.old![k])}</span>
                            <ArrowRight className="size-3 rtl:rotate-180" aria-label={t("history.changedTo")} />
                            <span className="font-medium">{value(k, r.new![k])}</span>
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

/** Link to the student, Group or Club the change belongs to (plain text once it's been deleted). */
function Subject({
  table,
  d,
  studentName,
  groupName,
  students,
  groups,
}: {
  table: Table;
  d: RowData;
  studentName: (id: number) => string;
  groupName: (id: number) => string;
  students: Map<number, unknown>;
  groups: Map<number, { name: string; color: string | null; kind: GroupKind }>;
}) {
  if (table === "group_schedule_entries") {
    const id = Number(d.group_id);
    const g = groups.get(id);
    return g ? (
      <Link href={`${KIND[g.kind].path}/${id}`} className="inline-flex items-center gap-1 hover:underline">
        <Dot color={g.color} />
        {g.name}
      </Link>
    ) : (
      <span>{groupName(id)}</span>
    );
  }
  const id = Number(d.student_id);
  return students.has(id) ? (
    <Link href={`/students/${id}`} className="hover:underline">
      {studentName(id)}
    </Link>
  ) : (
    <span>{studentName(id)}</span>
  );
}

/** One line describing the entry itself (its state after the change, or before a delete). */
function Summary({
  table,
  d,
  value,
  i18n: { t, f },
  seasonName,
}: {
  table: Table;
  d: RowData;
  value: (field: Field, v: unknown) => string;
  i18n: I18n;
  seasonName: (id: number) => string;
}) {
  const title = typeof d.title === "string" && d.title ? d.title : null;
  if (table === "student_exceptions") {
    return (
      <>
        {[title, `${value("starts_at", d.starts_at)} → ${value("ends_at", d.ends_at)}`, value("location_id", d.location_id), d.note]
          .filter(Boolean)
          .join(" · ")}
      </>
    );
  }
  const slot = `${f.weekday(Number(d.weekday), "long")} ${f.clock(String(d.start_time))}–${f.clock(String(d.end_time))}`;
  if (table === "students") {
    return <>{value("travel_minutes", d.travel_minutes)}</>;
  }
  if (table === "student_schedule_entries") return <>{[slot, title].filter(Boolean).join(" · ")}</>;
  return (
    <>
      {[slot, value("location_id", d.location_id), title, t("history.season", { name: seasonName(Number(d.season_id)) })]
        .filter(Boolean)
        .join(" · ")}
    </>
  );
}
