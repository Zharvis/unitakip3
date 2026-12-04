import Link from "next/link";
import { Suspense } from "react";
import { parseId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { groupFilter } from "@/lib/group-kind";
import { groupSections } from "@/lib/group-sections";
import { firstParam } from "@/lib/search-params";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { MarkBadge } from "@/modules/attendance/components/mark-icon";
import { RateValue } from "@/modules/attendance/components/rate-value";
import * as lists from "@/modules/attendance/lists";
import { average, byRate, rate, reportSort } from "@/modules/attendance/rate";
import * as report from "@/modules/attendance/report";
import { columns, period as periodOf, studentHref } from "@/modules/attendance/report-period";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Dot, Empty, PageHeader } from "@/components/ui";
import { ReportFilters } from "./report-filters";

export const generateMetadata = pageTitle("attendance.report.title");

type Props = PageProps<"/[lang]/attendance/report">;

/**
 * The attendance report: per student, their count per mark, their unmarked count and how many
 * Roll calls they were in, and their Attendance rate (modules/attendance/rate.ts) coloured by its
 * Rate band, with the average rate of each Group section and of every row shown, over the saved
 * Roll calls started in a period (`?from=&to=`, the current month by default), optionally under
 * one title (`?title=`) and for one Group's or Club's Members now (`?group=`), each Group section
 * by name or by rate (`?sort=rate`). Computed on read; no export.
 * Staff only; the page checks it itself.
 */
export default async function ReportPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("attendance.report.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} />}>
        <Report searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Report({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase }, { t, f }, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const [titles, marks, groups, levels] = await Promise.all([
    lists.titles(supabase),
    lists.weightedMarks(supabase),
    getGroups(supabase),
    lists.rateLevels(supabase),
  ]);
  const period = periodOf({ from: sp.from, to: sp.to });
  const wantedTitle = parseId(firstParam(sp.title));
  const titleId = titles.some((title) => title.id === wantedTitle) ? wantedTitle : null;
  const groupId = groupFilter(sp.group, groups);
  const sort = reportSort(sp.sort);

  const rows = (await report.read(supabase, { period, titleId, groupId })).map((r) => ({
    ...r,
    name: t("common.fullName", { first: r.firstName, last: r.lastName }),
    // The marks' current weights apply, retired marks included (ADR 0010).
    rate: rate(r.counts, marks),
  }));
  const realGroups = groups.filter((g) => g.kind === "group");
  const byName = groupSections(rows, realGroups, f.compare);
  const sections =
    sort === "rate" ? byName.map((s) => ({ ...s, students: s.students.toSorted(byRate(f.compare)) })) : byName;
  const headed = sections.some((s) => s.group !== null);
  const shown = columns(marks, rows);
  const totalCols = shown.length + 4;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-mute">{t("attendance.report.note")}</p>
      <ReportFilters
        period={period}
        titleId={titleId}
        groupId={groupId}
        sort={sort}
        titles={titles}
        groups={groups}
      />
      <Card>
        {rows.length === 0 ? (
          <Empty>{t("attendance.report.empty")}</Empty>
        ) : (
          <div className="-mx-1 overflow-x-auto px-1">
            <table className="w-full text-sm tabular-nums">
              <caption className="sr-only">
                {t("attendance.report.caption", { from: f.isoDate(period.from), to: f.isoDate(period.to) })}
              </caption>
              <thead className="text-xs text-mute">
                <tr>
                  <th scope="col" className="pb-2 text-start font-bold">
                    {t("attendance.report.student")}
                  </th>
                  {shown.map((m) => (
                    <th key={m.id} scope="col" className="px-2 pb-2 text-end font-bold whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <MarkBadge mark={m} />
                        {m.name}
                      </span>
                    </th>
                  ))}
                  <th scope="col" className="px-2 pb-2 text-end font-bold whitespace-nowrap">
                    {t("attendance.report.unmarked")}
                  </th>
                  <th scope="col" className="px-2 pb-2 text-end font-bold whitespace-nowrap">
                    {t("attendance.report.rollCalls")}
                  </th>
                  <th scope="col" className="ps-2 pb-2 text-end font-bold whitespace-nowrap">
                    {t("attendance.report.rate")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sections.flatMap(({ group, students: sectionRows }) => [
                  headed && (
                    <tr key={`section-${group?.id ?? "none"}`} className="bg-ground">
                      <th
                        scope="colgroup"
                        colSpan={totalCols - 1}
                        className="px-2 pt-3 pb-1.5 text-start text-xs font-bold text-mute"
                      >
                        <span className="sticky start-2 inline-flex max-w-[calc(100vw-4rem)] items-center gap-1.5">
                          {group && <Dot color={group.color} />}
                          <span className="truncate">{group?.name ?? t("students.groups.noGroup")}</span>
                          <span className="font-normal text-faint">{f.number(sectionRows.length)}</span>
                        </span>
                      </th>
                      <td className="pt-3 pb-1.5 ps-2 text-end text-xs whitespace-nowrap">
                        <span className="sr-only">{t("attendance.report.average")}: </span>
                        <RateValue t={t} value={average(sectionRows.map((r) => r.rate))} levels={levels} />
                      </td>
                    </tr>
                  ),
                  ...sectionRows.map((r) => (
                    <tr key={r.studentId}>
                      <th scope="row" className="py-2 pe-2 text-start font-semibold">
                        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Link
                            href={studentHref(r.studentId, { period, titleId })}
                            className="underline decoration-line underline-offset-4 hover:text-pine hover:decoration-current"
                          >
                            {r.name}
                          </Link>
                          {!r.isActive && <Badge>{t("common.inactive")}</Badge>}
                        </span>
                      </th>
                      {shown.map((m) => (
                        <td key={m.id} className={`px-2 py-2 text-end ${r.counts[m.id] ? "" : "text-mute"}`}>
                          {f.number(r.counts[m.id] ?? 0)}
                        </td>
                      ))}
                      <td className={`px-2 py-2 text-end ${r.unmarked ? "" : "text-mute"}`}>{f.number(r.unmarked)}</td>
                      <td className="px-2 py-2 text-end font-semibold">{f.number(r.rollCalls)}</td>
                      <td className="py-1.5 ps-2 text-end whitespace-nowrap">
                        <RateValue t={t} value={r.rate?.percent ?? null} counted={r.rate?.counted} levels={levels} />
                      </td>
                    </tr>
                  )),
                ])}
              </tbody>
              <tfoot className="border-t-2 border-line">
                <tr>
                  <th scope="row" colSpan={totalCols - 1} className="pt-3 pe-2 text-start font-bold">
                    <span className="sticky start-0">{t("attendance.report.overall")}</span>
                  </th>
                  <td className="pt-2.5 ps-2 text-end whitespace-nowrap">
                    <RateValue t={t} value={average(rows.map((r) => r.rate))} levels={levels} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
