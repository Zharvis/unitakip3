import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { parseId } from "@/lib/action";
import { firstParam } from "@/lib/search-params";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { Badge, Card, Dot, Empty, PageHeader, btn } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";
import { KIND } from "@/lib/group-kind";
import { studentHref } from "@/lib/routes";
import {
  readHistory,
  type HistoryGroupRef,
  type HistoryItem,
  type HistoryItemSubject,
  type HistoryStudentRef,
} from "@/lib/history-server";
import { history } from "@/modules/registry";

export const generateMetadata = pageTitle("history.title");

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
  const [{ supabase }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { t, f } = i18n;

  const { filter, target, moduleTabs, kindTabs, items, hasNext } = await readHistory(supabase, history, i18n, {
    studentPublicId: firstParam(sp.student) ?? null,
    groupId: parseId(firstParam(sp.group)),
    module: firstParam(sp.module) ?? null,
    kind: firstParam(sp.kind) ?? null,
    page: Math.max(1, Number.parseInt(firstParam(sp.page) ?? "1", 10) || 1),
  });

  const href = (over: { module?: string | null; kind?: string | null; page?: number }) => {
    const p = new URLSearchParams();
    if (filter.studentPublicId !== null) p.set("student", filter.studentPublicId);
    if (filter.groupId !== null) p.set("group", String(filter.groupId));
    const m = "module" in over ? over.module : filter.module;
    if (m) p.set("module", m);
    // Choosing another Module clears the kind, which may not be in it.
    const k = "kind" in over ? over.kind : "module" in over ? null : filter.kind;
    if (k && filter.groupId === null) p.set("kind", k);
    const pg = over.page ?? 1;
    if (pg > 1) p.set("page", String(pg));
    const qs = p.toString();
    return qs ? `/history?${qs}` : "/history";
  };

  // Group items under one heading per facility-local day.
  const days: { day: string; items: HistoryItem[] }[] = [];
  for (const item of items) {
    const day = f.date(item.changedAt);
    if (days.at(-1)?.day !== day) days.push({ day, items: [] });
    days.at(-1)!.items.push(item);
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-mute">{t("history.note")}</p>

      <div className="flex flex-wrap items-center gap-2">
        {target && (
          <span className="inline-flex items-center gap-1 rounded-[0.75rem] bg-sunken py-1 ps-2.5 pe-1 text-sm">
            {t(
              target.type === "student" ? "history.forStudent" : target.type === "club" ? "history.forClub" : "history.forGroup",
              { name: target.name },
            )}
            <Link href="/history" className={`${btn.ghost} !px-1 !py-0.5`} title={t("history.clearFilter")}>
              <X aria-hidden />
            </Link>
          </span>
        )}
        <nav className="inline-flex flex-wrap gap-1 rounded-full bg-sunken p-1 text-sm" aria-label={t("history.moduleFilterLabel")}>
          {moduleTabs.map((m) => (
            <Link
              key={m ?? "all"}
              href={href({ module: m })}
              aria-current={m === filter.module ? "page" : undefined}
              className={`rounded-full px-3.5 py-1 transition-all ${
                m === filter.module
                  ? "bg-surface font-bold text-ink-strong shadow-[var(--shadow-card)]"
                  : "font-semibold text-mute hover:text-ink"
              }`}
            >
              {t(m ? history.modules.find((x) => x.id === m)!.label : "history.modules.all")}
            </Link>
          ))}
        </nav>
        {kindTabs.length > 0 && (
          <nav className="flex flex-wrap gap-1 text-sm" aria-label={t("history.filterLabel")}>
            {kindTabs.map((k) => (
              <Link
                key={k ?? "all"}
                href={href({ kind: k })}
                aria-current={k === filter.kind ? "page" : undefined}
                className={`rounded-full px-3 py-1 text-sm transition-colors ${
                  k === filter.kind
                    ? "bg-sunken font-bold text-ink-strong"
                    : "font-semibold text-mute hover:bg-sunken hover:text-ink"
                }`}
              >
                {t(k ? history.kindLabel(k) : "history.kinds.all")}
              </Link>
            ))}
          </nav>
        )}
      </div>

      {items.length === 0 ? (
        <Empty>{filter.page > 1 ? t("history.noMore") : t("history.empty")}</Empty>
      ) : (
        days.map(({ day, items: dayItems }) => (
          <Card key={day} title={day}>
            <ul className="flex flex-col divide-y divide-line text-sm">
              {dayItems.map((item) => (
                <li key={item.id} className="flex flex-col gap-1 py-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-xs tabular-nums text-mute" title={f.dateTime(item.changedAt)}>
                      {f.time(item.changedAt)}
                    </span>
                    <span className="font-medium">{item.actor}</span>
                    <Badge tone={ACTION_TONE[item.action]}>{item.actionLabel}</Badge>
                    <span className="text-mute">{item.tableLabel}</span>
                    <Subject subject={item.subject} />
                  </div>
                  <p className="text-mute">{item.summary}</p>
                  {item.changes.length > 0 && (
                    <ul className="flex flex-col gap-0.5 text-xs">
                      {item.changes.map((change) => (
                        <li key={change.field} className="flex flex-wrap items-center gap-1">
                          <span className="text-mute">{change.label}:</span>
                          <span className="line-through decoration-faint">{change.before}</span>
                          <ArrowRight className="size-3 rtl:rotate-180" aria-label={t("history.changedTo")} />
                          <span className="font-medium">{change.after}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))
      )}

      {(filter.page > 1 || hasNext) && (
        <div className="flex justify-between gap-3">
          {filter.page > 1 ? (
            <Link href={href({ page: filter.page - 1 })} className={btn.secondary}>
              <ArrowLeft aria-hidden className="rtl:rotate-180" />
              {t("history.newer")}
            </Link>
          ) : (
            <span />
          )}
          {hasNext && (
            <Link href={href({ page: filter.page + 1 })} className={btn.secondary}>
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
function Subject({ subject }: { subject: HistoryItemSubject | null }) {
  if (subject === null) return null;
  if (subject.type === "membership")
    return (
      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
        <StudentLink student={subject.student} />
        <GroupLink group={subject.group} />
      </span>
    );
  if (subject.type === "group") return <GroupLink group={subject.group} />;
  return <StudentLink student={subject.student} />;
}

function StudentLink({ student }: { student: HistoryStudentRef }) {
  return student.live && student.publicId ? (
    <Link href={studentHref(student.publicId)} className="hover:underline">
      {student.name}
    </Link>
  ) : (
    <span>{student.name}</span>
  );
}

function GroupLink({ group }: { group: HistoryGroupRef }) {
  return group.live ? (
    <Link href={`${KIND[group.kind].path}/${group.id}`} className="inline-flex items-center gap-1 hover:underline">
      <Dot color={group.color} />
      {group.name}
    </Link>
  ) : (
    <span>{group.name}</span>
  );
}
