import Link from "next/link";
import { Play } from "lucide-react";
import { Suspense } from "react";
import { requireRollCallAccess } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { MarkBadge } from "@/modules/attendance/components/mark-icon";
import * as lists from "@/modules/attendance/lists";
import { overviewFilter, overviewHref } from "@/modules/attendance/overview-filter";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { ListSkeleton } from "@/components/skeleton";
import { PageActions, PageFilters } from "@/components/page-actions";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { ReportCard } from "@/modules/attendance/report-card";
import { NewRollCallButton } from "./new-roll-call-button";
import { OverviewFilters } from "./overview-filters";
import { Pager } from "@/components/pager";

export const generateMetadata = pageTitle("attendance.overview.title");

type Props = PageProps<"/[lang]/attendance">;

/**
 * The Attendance overview: the Roll calls, filtered by title and start date (in the URL) and 50 per
 * page, open ones pinned on top, then saved ones newest first, each with its counts per mark and
 * its unmarked count. Staff see every Roll call; a Roll call taker (ADR 0008) the ones the database
 * lets them read (the open ones, and those they took for an hour after saving). Every row says who
 * started it. On a phone the open Roll calls come before the rates card and the saved ones after it;
 * from md up the card sits above the one list. The page checks access itself.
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
      {/* Below md the open Roll calls come first, then the rates card, then the rest (CSS order). */}
      <div className="flex flex-col gap-4">
        <Suspense fallback={null}>
          <ReportCard className="max-md:order-2" />
        </Suspense>
        <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={3} />}>
          <Overview searchParams={searchParams} />
        </Suspense>
      </div>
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
  const [{ rollCalls: list, hasNext }, marks, titles, [openRollCall]] = await Promise.all([
    rollCalls.overview(supabase, filter),
    lists.marks(supabase),
    lists.titles(supabase),
    // The newest open one, whichever page of the list it is on.
    rollCalls.open(supabase),
  ]);
  const filtered = filter.titleId !== null || filter.from !== null || filter.to !== null;
  const { page } = filter;

  const open = list.filter((rc) => rc.status === "open");
  const anySaved = open.length < list.length;
  const row = (rc: rollCalls.Summary, className?: string) => <RollCallRow key={rc.id} rc={rc} marks={marks} i18n={{ t, f }} className={className} />;

  // `contents`: these join the page's column, where CSS order puts them around the rates card.
  return (
    <div className="contents">
      {openRollCall && (
        <PageActions
          actions={[{ key: "continue", label: t("pageActions.continueRollCall"), icon: <Play />, order: 0, href: `/attendance/${openRollCall.publicId}` }]}
        />
      )}
      <PageFilters label={t("attendance.overview.filters")} order={2}>
        <OverviewFilters filter={filter} titles={titles.map(({ id, name, retiredAt }) => ({ id, name, retiredAt }))} />
      </PageFilters>
      {list.length === 0 ? (
        <Card className="max-md:order-3">
          <Empty>
            {page > 1 ? t("attendance.overview.noMore") : filtered ? t("attendance.overview.noMatch") : t("attendance.overview.empty")}
          </Empty>
        </Card>
      ) : (
        <>
          {open.length > 0 && (
            <Card className="md:hidden max-md:order-1">
              <ul className="-my-2 flex flex-col divide-y divide-line">{open.map((rc) => row(rc))}</ul>
            </Card>
          )}
          <Card className={`max-md:order-3 ${anySaved ? "" : "max-md:hidden"}`}>
            <ul className="-my-2 flex flex-col divide-y divide-line">
              {/* On a phone the open ones are in the card above instead. */}
              {list.map((rc) => row(rc, rc.status === "open" ? "max-md:hidden" : undefined))}
            </ul>
          </Card>
        </>
      )}

      <div className="empty:hidden max-md:order-3">
        <Pager
          page={page}
          hasNext={hasNext}
          newerHref={overviewHref({ ...filter, page: page - 1 })}
          olderHref={overviewHref({ ...filter, page: page + 1 })}
          newer={t("attendance.overview.newer")}
          older={t("attendance.overview.older")}
        />
      </div>
    </div>
  );
}

/** One Roll call of the list: title and status, when and by whom it was started, its counts. */
function RollCallRow({
  rc,
  marks,
  i18n: { t, f },
  className,
}: {
  rc: rollCalls.Summary;
  marks: Awaited<ReturnType<typeof lists.marks>>;
  i18n: Pick<I18n, "t" | "f">;
  className?: string;
}) {
  return (
    <li className={className}>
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
  );
}
