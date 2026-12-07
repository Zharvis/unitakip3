import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { MarkBadge } from "@/modules/attendance/components/mark-icon";
import { RateValue } from "@/modules/attendance/components/rate-value";
import * as report from "@/modules/attendance/report";
import { resolveReportView, studentHref } from "@/modules/attendance/report-period";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Dot, Empty, PageHeader } from "@/components/ui";
import { ReportExportMenu } from "./report-export-menu";
import { ReportFilters } from "./report-filters";
import { ReportMatrix } from "./report-matrix";

export const generateMetadata = pageTitle("attendance.report.title");

type Props = PageProps<"/[lang]/attendance/report">;

/**
 * The attendance report: by default, a spreadsheet matrix of saved Roll calls (grouped by day,
 * oldest to newest) with sticky Student and Attendance rate columns and per-Roll-call averages;
 * switchable (`?view=summary`) to the per-mark counts summary. Filtered by period (`?from=&to=`,
 * the active Cycle covering today by default, or the current month when none covers today), Roll
 * call title (`?title=`), Group or Club (`?group=`), and sorted per Group section by name or by
 * rate (`?sort=rate`). Computed on read by `modules/attendance/report.ts`; staff only.
 */
export default async function ReportPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title={t("attendance.report.title")} />
          <ListSkeleton label={t("common.loading")} />
        </>
      }
    >
      <Report searchParams={searchParams} />
    </Suspense>
  );
}

async function Report({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase }, i18n, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const now = new Date();
  const { t, f } = i18n;
  const view = resolveReportView(sp.view);
  const { filters, cycles, titles, groups, levels, columns, rows, sections, headed, overallAverage, matrix } =
    await report.read(supabase, i18n, sp, { now });
  const { period, titleId, groupId, sort } = filters;
  const totalCols = columns.length + 4;
  const selectedGroupName = groupId === null ? null : (groups.find((g) => g.id === groupId)?.name ?? null);
  const selectedTitleName = titleId === null ? null : (titles.find((item) => item.id === titleId)?.name ?? null);
  const canExportMatrix = rows.length > 0 && matrix.rollCalls.length > 0;

  return (
    <>
      <PageHeader title={t("attendance.report.title")}>
        {view === "matrix" && (
          <ReportExportMenu
            matrix={matrix}
            sections={sections}
            headed={headed}
            levels={levels}
            overallAverage={overallAverage}
            period={period}
            sort={sort}
            groupName={selectedGroupName}
            titleName={selectedTitleName}
            disabled={!canExportMatrix}
          />
        )}
      </PageHeader>
      <div className="flex flex-col gap-4">
      <p className="text-sm text-mute">{t("attendance.report.note")}</p>
      <ReportFilters
        period={period}
        nowIso={now.toISOString()}
        titleId={titleId}
        groupId={groupId}
        sort={sort}
        view={view}
        cycles={cycles}
        titles={titles}
        groups={groups}
      />
      {rows.length === 0 ? (
        <Card>
          <Empty>{t("attendance.report.empty")}</Empty>
        </Card>
      ) : view === "matrix" && matrix.rollCalls.length > 0 ? (
        <ReportMatrix
          matrix={matrix}
          sections={sections}
          headed={headed}
          levels={levels}
          overallAverage={overallAverage}
          period={period}
          titleId={titleId}
        />
      ) : (
        <Card className="overflow-hidden !p-0">
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="attendance-summary-caption"
            className="report-matrix-scroll relative overflow-x-auto overscroll-x-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pine"
          >
            <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
              <caption id="attendance-summary-caption" className="sr-only">
                {t("attendance.report.caption", { from: f.isoDate(period.from), to: f.isoDate(period.to) })}
              </caption>
              <thead className="text-xs text-mute">
                <tr>
                  <th
                    scope="col"
                    className="sticky start-0 z-20 w-[var(--name-col)] min-w-[var(--name-col)] max-w-[var(--name-col)] border-b border-line bg-surface px-3 py-2.5 text-start font-bold"
                  >
                    {t("attendance.report.student")}
                  </th>
                  <th
                    scope="col"
                    title={t("attendance.report.rate")}
                    className="report-matrix-pin-edge z-20 w-[var(--rate-col)] min-w-[var(--rate-col)] max-w-[var(--rate-col)] border-b border-e border-line bg-surface px-1 py-2.5 text-center font-bold whitespace-nowrap sm:px-2"
                  >
                    {t("attendance.report.rateShort")}
                  </th>
                  {columns.map((m) => (
                    <th key={m.id} scope="col" className="border-b border-line bg-surface px-3 py-2.5 text-end font-bold whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <MarkBadge mark={m} />
                        {m.name}
                      </span>
                    </th>
                  ))}
                  <th scope="col" className="border-b border-line bg-surface px-3 py-2.5 text-end font-bold whitespace-nowrap">
                    {t("attendance.report.unmarked")}
                  </th>
                  <th scope="col" className="border-b border-line bg-surface px-3 py-2.5 text-end font-bold whitespace-nowrap">
                    {t("attendance.report.rollCalls")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sections.flatMap(({ group, students: sectionRows, average }) => [
                  headed && (
                    <tr key={`section-${group?.id ?? "none"}`}>
                      <th
                        scope="colgroup"
                        className="sticky start-0 z-10 w-[var(--name-col)] min-w-[var(--name-col)] max-w-[var(--name-col)] border-b border-line bg-ground px-3 pt-3 pb-1.5 text-start text-xs font-bold text-mute"
                      >
                        <span className="inline-flex max-w-full items-center gap-1.5">
                          {group && <Dot color={group.color} />}
                          <span className="truncate">{group?.name ?? t("students.groups.noGroup")}</span>
                          <span className="font-normal text-faint">{f.number(sectionRows.length)}</span>
                        </span>
                      </th>
                      <td className="report-matrix-pin-edge z-10 w-[var(--rate-col)] min-w-[var(--rate-col)] max-w-[var(--rate-col)] border-b border-e border-line bg-ground px-0.5 pt-3 pb-1.5 text-center sm:px-2 text-xs whitespace-nowrap">
                        <span className="sr-only">{t("attendance.report.average")}: </span>
                        <RateValue t={t} value={average} levels={levels} compact />
                      </td>
                      <td colSpan={totalCols - 2} className="border-b border-line bg-ground" />
                    </tr>
                  ),
                  ...sectionRows.map((r) => (
                    <tr key={r.studentId} className="group">
                      <th
                        scope="row"
                        className="sticky start-0 z-10 w-[var(--name-col)] min-w-[var(--name-col)] max-w-[var(--name-col)] border-b border-line bg-surface px-3 py-2 text-start font-semibold transition-colors group-hover:bg-surface-hover"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Link
                            href={studentHref(r.studentId, { period, titleId })}
                            title={r.name}
                            className="truncate underline decoration-line underline-offset-4 hover:text-pine hover:decoration-current"
                          >
                            {r.name}
                          </Link>
                          {!r.isActive && <Badge>{t("common.inactive")}</Badge>}
                        </span>
                      </th>
                      <td className="report-matrix-pin-edge z-10 w-[var(--rate-col)] min-w-[var(--rate-col)] max-w-[var(--rate-col)] border-b border-e border-line bg-surface px-0.5 py-1.5 text-center text-xs sm:px-2 whitespace-nowrap transition-colors group-hover:bg-surface-hover">
                        <RateValue t={t} value={r.rate?.percent ?? null} counted={r.rate?.counted} levels={levels} compact />
                      </td>
                      {columns.map((m) => (
                        <td
                          key={m.id}
                          className={`border-b border-line bg-surface px-3 py-2 text-end transition-colors group-hover:bg-surface-hover ${r.counts[m.id] ? "" : "text-mute"}`}
                        >
                          {f.number(r.counts[m.id] ?? 0)}
                        </td>
                      ))}
                      <td
                        className={`border-b border-line bg-surface px-3 py-2 text-end transition-colors group-hover:bg-surface-hover ${r.unmarked ? "" : "text-mute"}`}
                      >
                        {f.number(r.unmarked)}
                      </td>
                      <td className="border-b border-line bg-surface px-3 py-2 text-end font-semibold transition-colors group-hover:bg-surface-hover">
                        {f.number(r.rollCalls)}
                      </td>
                    </tr>
                  )),
                ])}
              </tbody>
              <tfoot>
                <tr>
                  <th
                    scope="row"
                    title={t("attendance.report.overall")}
                    className="sticky start-0 z-10 w-[var(--name-col)] min-w-[var(--name-col)] max-w-[var(--name-col)] border-t-2 border-line bg-ground px-3 py-2.5 text-start text-xs font-bold text-ink-strong"
                  >
                    <span className="truncate">{t("attendance.report.averageShort")}</span>
                  </th>
                  <td className="report-matrix-pin-edge z-10 w-[var(--rate-col)] min-w-[var(--rate-col)] max-w-[var(--rate-col)] border-t-2 border-e border-line bg-ground px-0.5 py-2.5 text-center text-xs sm:px-2 whitespace-nowrap">
                    <RateValue t={t} value={overallAverage} levels={levels} compact />
                  </td>
                  <td colSpan={totalCols - 2} className="border-t-2 border-line bg-ground" />
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}
      </div>
    </>
  );
}
