import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { requireRollCallAccess } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { MarkBadge } from "@/modules/attendance/components/mark-icon";
import * as lists from "@/modules/attendance/lists";
import { overviewFilter, overviewHref } from "@/modules/attendance/overview-filter";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader, btn } from "@/components/ui";
import { NewRollCallButton } from "./new-roll-call-button";
import { OverviewFilters } from "./overview-filters";

export const generateMetadata = pageTitle("attendance.overview.title");

type Props = PageProps<"/[lang]/attendance">;

/**
 * The Attendance overview: the Roll calls, filtered by title and start date (in the URL) and 50 per
 * page, open ones pinned on top, then saved ones newest first, each with its counts per mark and
 * its unmarked count. Staff see every Roll call; a Roll call taker (ADR 0008) the ones the database
 * lets them read (the open ones, and those they took for an hour after saving). The page checks access itself.
 */
export default async function AttendancePage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("attendance.overview.title")}>
        <Suspense fallback={null}>
          <StartAction />
        </Suspense>
      </PageHeader>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={3} />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** New roll call, for staff and Roll call takers alike. */
async function StartAction() {
  await requireRollCallAccess();
  return <NewRollCallButton />;
}

async function Overview({ searchParams }: Pick<Props, "searchParams">) {
  const filter = overviewFilter(await searchParams);
  const [{ supabase }, { t, f }] = await Promise.all([requireRollCallAccess(), getI18n()]);
  const [{ rollCalls: list, hasNext }, marks, titles] = await Promise.all([
    rollCalls.overview(supabase, filter),
    lists.marks(supabase),
    lists.titles(supabase),
  ]);
  const filtered = filter.titleId !== null || filter.from !== null || filter.to !== null;
  const { page } = filter;

  return (
    <div className="flex flex-col gap-4">
      <OverviewFilters filter={filter} titles={titles.map(({ id, name, retiredAt }) => ({ id, name, retiredAt }))} />
      {list.length === 0 ? (
        <Card>
          <Empty>
            {page > 1 ? t("attendance.overview.noMore") : filtered ? t("attendance.overview.noMatch") : t("attendance.overview.empty")}
          </Empty>
        </Card>
      ) : (
        <Card>
          <ul className="-my-2 flex flex-col divide-y divide-line">
            {list.map((rc) => (
              <li key={rc.id}>
                <Link
                  href={`/attendance/${rc.publicId}`}
                  className="-mx-2 flex flex-col gap-1 rounded-[0.75rem] px-2 py-2.5 transition-colors hover:bg-surface-hover sm:flex-row sm:items-center sm:gap-3"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2 font-semibold">
                      <span className={`truncate ${rc.title ? "" : "text-mute"}`}>{rc.title ?? t("attendance.untitled")}</span>
                      <Badge tone={rc.status === "open" ? "amber" : "slate"}>{t(`attendance.status.${rc.status}`)}</Badge>
                    </span>
                    <span className="text-xs text-mute">
                      {f.dateTime(rc.startedAt)}
                      {rc.startedBy && ` · ${t("attendance.overview.startedBy", { name: rc.startedBy })}`}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-mute">
                    {marks
                      .filter((m) => rc.counts[m.id])
                      .map((m) => (
                        <span key={m.id} className="inline-flex items-center gap-1">
                          <MarkBadge mark={m} />
                          {m.name} {f.number(rc.counts[m.id])}
                        </span>
                      ))}
                    <span className={rc.unmarked > 0 && rc.status === "open" ? "font-semibold text-warn" : undefined}>
                      {t("attendance.overview.unmarked", { count: rc.unmarked })}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {(page > 1 || hasNext) && (
        <div className="flex justify-between gap-3">
          {page > 1 ? (
            <Link href={overviewHref({ ...filter, page: page - 1 })} className={btn.secondary}>
              <ArrowLeft aria-hidden className="rtl:rotate-180" />
              {t("attendance.overview.newer")}
            </Link>
          ) : (
            <span />
          )}
          {hasNext && (
            <Link href={overviewHref({ ...filter, page: page + 1 })} className={btn.secondary}>
              {t("attendance.overview.older")}
              <ArrowRight aria-hidden className="rtl:rotate-180" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
