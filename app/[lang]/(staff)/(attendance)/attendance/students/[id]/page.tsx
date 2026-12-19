import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, UserRound } from "lucide-react";
import { parsePublicId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { studentHref } from "@/lib/routes";
import { manifest } from "@/modules/attendance/manifest";
import { BlockLine } from "@/modules/attendance/components/block-line";
import { MarkBadge } from "@/modules/attendance/components/mark-icon";
import { RateValue } from "@/modules/attendance/components/rate-value";
import { HistoryWeeks, MarkTotals, ShowFilter } from "@/modules/attendance/components/history";
import { NOT_PRESENT, markTotals, notPresentOnly } from "@/modules/attendance/history";
import { studentHref as studentAttendanceHref } from "@/modules/attendance/report-period";
import { firstParam } from "@/lib/search-params";
import * as report from "@/modules/attendance/report";
import { StudentFilters } from "./student-filters";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader, backLink, btn } from "@/components/ui";

/** The Student page's tab showing Attendance's Student panel: the Module's id. */
const ATTENDANCE_TAB = manifest.id;

export const generateMetadata = pageTitle("attendance.student.pageTitle");

type Props = PageProps<"/[lang]/attendance/students/[id]">;

/**
 * One student's Roll calls started in a period (`?from=&to=`, the Cycle covering today by default
 * or the current month when none covers today, as the Report's), optionally under one title
 * (`?title=`): totals per mark, then newest first grouped by week and day, open ones tagged, each
 * with their mark (or unmarked), note and the Block stored when they were added, linking to the
 * Roll call (the totals, like the rate, count the saved ones only); `?show=not-present` keeps only marks other than present. At the top, their Attendance rate
 * for the period, from the saved ones only, computed by `modules/attendance/report.ts` so it
 * matches the Report's row. Inactive Students keep theirs. Staff only; the page checks it itself.
 */
export default async function StudentRollCallsPage({ params, searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <Link href="/attendance" className={`${backLink} mb-2`}>
        <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("attendance.take.back")}
      </Link>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <StudentRollCalls params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function StudentRollCalls({ params, searchParams }: Props) {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();
  const [{ supabase }, i18n, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const { t, f } = i18n;
  const data = await report.ofStudentByPublicId(supabase, i18n, publicId, sp);
  if (!data) notFound();
  const { student, filters, cycles, titles, levels, rate, marks, rollCalls } = data;
  const notPresent = firstParam(sp.show) === NOT_PRESENT;
  const shown = notPresent ? notPresentOnly(rollCalls) : rollCalls;
  const hrefOf = (only: boolean) => studentAttendanceHref(student.publicId, { ...filters, notPresent: only });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={student.name}>
        {!student.isActive && <Badge>{t("common.inactive")}</Badge>}
        {/* Back to where the Roster shows this Student, on Attendance's tab. */}
        <Link href={studentHref(student.publicId, { tab: ATTENDANCE_TAB })} className={`${btn.secondary} ms-auto`}>
          <UserRound aria-hidden />
          {t("attendance.student.roster")}
        </Link>
      </PageHeader>
      <StudentFilters
        studentPublicId={student.publicId}
        period={filters.period}
        titleId={filters.titleId}
        notPresent={notPresent}
        cycles={cycles}
        titles={titles}
      />
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">{t("attendance.report.rate")}</span>
          <RateValue t={t} value={rate?.percent ?? null} counted={rate?.counted} levels={levels} />
        </div>
        <p className="text-xs text-mute">{t("attendance.student.rateNote")}</p>
      </div>
      <MarkTotals t={t} f={f} totals={markTotals(rollCalls, marks)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-mute">{t("attendance.student.count", { count: shown.length })}</p>
        <ShowFilter
          t={t}
          notPresent={notPresent}
          hrefs={{
            all: hrefOf(false),
            notPresent: hrefOf(true),
          }}
        />
      </div>
      {shown.length === 0 ? (
        <Card>
          <Empty>{t(notPresent && rollCalls.length > 0 ? "attendance.student.emptyNotPresent" : "attendance.student.empty")}</Empty>
        </Card>
      ) : (
        <HistoryWeeks
          i18n={i18n}
          items={shown}
          itemKey={(rc) => rc.rollCallId}
          item={(rc) => (
            <Link
              href={`/attendance/${rc.rollCallPublicId}`}
              className="flex flex-col gap-1 rounded-[var(--radius-card)] bg-surface px-4 py-3 shadow-[var(--shadow-card)] hover:bg-surface-hover sm:flex-row sm:items-center sm:gap-3"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2 font-semibold">
                  <span className={`truncate ${rc.title ? "" : "text-mute"}`}>{rc.title ?? t("attendance.untitled")}</span>
                  {rc.status === "open" && <Badge tone="amber">{t("attendance.status.open")}</Badge>}
                  <span className="ms-auto shrink-0 text-xs font-normal text-mute tabular-nums">{f.time(rc.startedAt)}</span>
                </span>
                {rc.block && <BlockLine block={rc.block} prefixed />}
                {rc.note && <span className="text-xs text-ink">{rc.note}</span>}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold">
                {rc.mark ? (
                  <>
                    <MarkBadge mark={rc.mark} />
                    {rc.mark.name}
                  </>
                ) : (
                  <span className="text-mute">{t("attendance.take.unmarked")}</span>
                )}
              </span>
            </Link>
          )}
        />
      )}
    </div>
  );
}
