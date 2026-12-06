"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { MarkIcon } from "@/modules/attendance/components/mark-icon";
import { RateValue } from "@/modules/attendance/components/rate-value";
import { band, formatPercent, type Band, type Levels } from "@/modules/attendance/rate";
import type { ReportSection } from "@/modules/attendance/report";
import type { ReportMatrix as ReportMatrixData } from "@/modules/attendance/report-matrix";
import { studentHref, type Period } from "@/modules/attendance/report-period";
import { Badge, Card, Dot } from "@/components/ui";

/** "04.12.2026" -> "04.12", "2026-12-04" -> "12-04": the facility date format minus its year. */
function withoutYear(date: string) {
  return date.replace(/^\d{4}\D|\D\d{4}$/, "");
}

const FOOTER_BAND_TEXT: Record<Band, string> = {
  green: "text-ok",
  yellow: "text-warn",
  red: "text-danger",
};

/**
 * Spreadsheet-style Attendance Report matrix:
 * - Sticky start columns: Student (# + Name) and Attendance rate (XY%)
 * - Two-row grouped header: facility-local Date spanning that day's saved Roll calls, oldest -> newest;
 *   Roll call titles run vertically (bottom-to-top) so each column is only as wide as a mark
 * - Color-tinted mark cells matching each mark's configured colour and icon/code
 * - Sticky bottom Average row with overall average and each Roll call's weighted rate
 * - Auto-scrolls horizontally to the latest Roll calls on mount and period changes
 */
export function ReportMatrix({
  matrix,
  sections,
  headed,
  levels,
  overallAverage,
  period,
  titleId,
}: {
  matrix: ReportMatrixData;
  sections: readonly ReportSection[];
  headed: boolean;
  levels: Levels;
  overallAverage: number | null;
  period: Period;
  titleId: number | null;
}) {
  const { t, f } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const captionId = useId();
  const [scrolledX, setScrolledX] = useState(false);
  const sameYear = period.from.slice(0, 4) === period.to.slice(0, 4);

  const markById = useMemo(() => new Map(matrix.marks.map((m) => [m.id, m])), [matrix.marks]);
  const rowNumberByStudent = useMemo(() => {
    const map = new Map<number, number>();
    let n = 0;
    for (const s of sections) {
      for (const r of s.students) {
        n += 1;
        map.set(r.studentId, n);
      }
    }
    return map;
  }, [sections]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const isRtl = getComputedStyle(el).direction === "rtl";
    el.scrollLeft = isRtl ? -el.scrollWidth : el.scrollWidth;
    setScrolledX(Math.abs(el.scrollLeft) > 1);
  }, [matrix.rollCalls.length, period.from, period.to, titleId]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const next = Math.abs(el.scrollLeft) > 1;
    setScrolledX((prev) => (prev === next ? prev : next));
  };

  return (
    <Card className="overflow-hidden !p-0">
      {/* Compact mark legend & Roll call count strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line px-3 py-2 sm:px-4 sm:py-2.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-mute sm:gap-x-3">
          {matrix.marks.map((m) => (
            <span key={m.id} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="mark-cell inline-flex size-5 shrink-0 items-center justify-center rounded-md"
                style={{ "--c": m.color } as React.CSSProperties}
              >
                <MarkIcon mark={m} size="sm" />
              </span>
              <span>{m.name}</span>
            </span>
          ))}
        </div>
        <span className="text-xs font-semibold text-mute whitespace-nowrap">
          {t("attendance.report.rollCallCount", { count: matrix.rollCalls.length })}
        </span>
      </div>

      <div
        ref={scrollRef}
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        onScroll={handleScroll}
        data-scrolled-x={scrolledX ? "true" : undefined}
        className="report-matrix-scroll relative max-h-[calc(100dvh-13.5rem)] md:max-h-[min(75vh,46rem)] overflow-auto overscroll-x-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pine"
      >
        <table className="w-max border-separate [&_tr>:last-child]:border-e border-spacing-0 text-sm tabular-nums">
          <caption id={captionId} className="sr-only">
            {t("attendance.report.caption", { from: f.isoDate(period.from), to: f.isoDate(period.to) })}
          </caption>

          <thead>
            <tr>
              <th
                scope="col"
                rowSpan={2}
                className="sticky top-0 start-0 z-30 w-[var(--name-col)] min-w-[var(--name-col)] max-w-[var(--name-col)] border-b border-(color:--grid) bg-surface px-2 py-2 align-bottom text-start text-xs font-bold text-mute sm:px-3"
              >
                <span className="inline-grid w-full grid-cols-[minmax(0,1fr)] items-center gap-1.5 sm:grid-cols-[1.5rem_minmax(0,1fr)]">
                  <span className="hidden text-faint sm:inline" aria-hidden>
                    #
                  </span>
                  <span>{t("attendance.report.student")}</span>
                </span>
              </th>
              <th
                scope="col"
                rowSpan={2}
                title={t("attendance.report.rate")}
                className="report-matrix-pin-edge top-0 z-30 w-[var(--rate-col)] min-w-[var(--rate-col)] max-w-[var(--rate-col)] border-b border-e border-(color:--grid) bg-surface px-1 py-2 align-bottom text-center text-xs font-bold text-mute whitespace-nowrap sm:px-2"
              >
                {t("attendance.report.rateShort")}
              </th>

              {matrix.days.map((day, dayIdx) => (
                <th
                  key={day.day}
                  scope="colgroup"
                  colSpan={day.rollCalls.length}
                  className={`sticky top-0 z-20 h-[var(--date-row-h)] border-b border-(color:--grid) bg-ground px-0 py-1 text-center text-[0.6875rem] font-bold text-mute whitespace-nowrap ${
                    dayIdx > 0 ? "border-s border-s-(color:--grid-strong)" : ""
                  }`}
                >
                  {sameYear ? (
                    <span title={f.isoDate(day.day)}>{withoutYear(f.isoDate(day.day))}</span>
                  ) : (
                    f.isoDate(day.day)
                  )}
                </th>
              ))}
            </tr>

            <tr>
              {matrix.days.flatMap((day, dayIdx) =>
                day.rollCalls.map((rc, rcIdx) => {
                  const divider = rcIdx === 0 ? (dayIdx > 0 ? "border-s border-s-(color:--grid-strong)" : "") : "border-s border-(color:--grid)";
                  const titleText = rc.title ?? t("attendance.untitled");
                  return (
                    <th
                      key={rc.id}
                      scope="col"
                      className={`sticky top-[var(--date-row-h)] z-20 h-[var(--rc-head-h)] w-[var(--rc-col)] min-w-[var(--rc-col)] max-w-[var(--rc-col)] border-b border-(color:--grid) bg-surface px-0 py-1.5 text-center align-bottom text-[0.6875rem] leading-tight font-semibold text-ink sm:text-xs ${divider}`}
                    >
                      {/* Turned a quarter anticlockwise: reads bottom-to-top, start aligned to the body. */}
                      <Link
                        href={`/attendance/${rc.id}`}
                        title={`${titleText} · ${f.dateTime(rc.startedAt)}`}
                        className="inline-block max-h-[calc(var(--rc-head-h)-0.75rem)] truncate align-bottom rotate-180 rounded px-0.5 py-1 [writing-mode:vertical-rl] transition-colors hover:bg-surface-hover hover:text-pine"
                      >
                        {titleText}
                      </Link>
                    </th>
                  );
                }),
              )}
            </tr>
          </thead>

          <tbody>
            {sections.flatMap(({ group, students: sectionRows, average }) => [
              headed && (
                <tr key={`section-${group?.id ?? "none"}`}>
                  <th
                    scope="colgroup"
                    className="sticky start-0 z-10 w-[var(--name-col)] min-w-[var(--name-col)] max-w-[var(--name-col)] border-b border-(color:--grid) bg-ground px-2 pt-2.5 pb-1.5 text-start text-xs font-bold text-mute sm:px-3"
                  >
                    <span className="inline-flex max-w-full items-center gap-1.5">
                      {group && <Dot color={group.color} />}
                      <span className="truncate">{group?.name ?? t("students.groups.noGroup")}</span>
                      <span className="font-normal text-faint">{f.number(sectionRows.length)}</span>
                    </span>
                  </th>
                  <td className="report-matrix-pin-edge z-10 w-[var(--rate-col)] min-w-[var(--rate-col)] max-w-[var(--rate-col)] border-b border-e border-(color:--grid) bg-ground px-0.5 pt-2.5 pb-1.5 text-center text-xs sm:px-1.5">
                    <span className="sr-only">{t("attendance.report.average")}: </span>
                    <RateValue t={t} value={average} levels={levels} compact />
                  </td>
                  <td colSpan={matrix.rollCalls.length} className="border-b border-(color:--grid) bg-ground" />
                </tr>
              ),
              ...sectionRows.map((r) => {
                const currentNum = rowNumberByStudent.get(r.studentId) ?? 0;
                const studentCells = matrix.cells[r.studentId];

                return (
                  <tr key={r.studentId} className="group h-[var(--rc-col)]">
                    <th
                      scope="row"
                      className="sticky start-0 z-10 w-[var(--name-col)] min-w-[var(--name-col)] max-w-[var(--name-col)] border-b border-(color:--grid) bg-surface px-2 py-1.5 text-start font-normal sm:px-3 transition-colors group-hover:bg-surface-hover"
                    >
                      <span className="inline-grid w-full grid-cols-[minmax(0,1fr)] items-center gap-1.5 sm:grid-cols-[1.5rem_minmax(0,1fr)]">
                        <span className="hidden text-xs text-faint sm:inline">{f.number(currentNum)}</span>
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Link
                            href={studentHref(r.studentId, { period, titleId })}
                            title={r.name}
                            className="truncate font-medium text-ink underline decoration-line underline-offset-4 hover:text-pine hover:decoration-current"
                          >
                            {r.name}
                          </Link>
                          {!r.isActive && <Badge>{t("common.inactive")}</Badge>}
                        </span>
                      </span>
                    </th>

                    <td className="report-matrix-pin-edge z-10 w-[var(--rate-col)] min-w-[var(--rate-col)] max-w-[var(--rate-col)] border-b border-e border-(color:--grid) bg-surface px-0.5 py-1.5 text-center text-xs transition-colors sm:px-1.5 group-hover:bg-surface-hover">
                      <RateValue t={t} value={r.rate?.percent ?? null} counted={r.rate?.counted} levels={levels} compact />
                    </td>

                    {matrix.days.flatMap((day, dayIdx) =>
                      day.rollCalls.map((rc, rcIdx) => {
                        const divider =
                          rcIdx === 0 ? (dayIdx > 0 ? "border-s border-s-(color:--grid-strong)" : "") : "border-s border-(color:--grid)";
                        const inRollCall = studentCells !== undefined && rc.id in studentCells;
                        const markId = inRollCall ? studentCells[rc.id] : undefined;
                        const mark = markId !== undefined && markId !== null ? markById.get(markId) : undefined;
                        const titleText = rc.title ?? t("attendance.untitled");

                        if (mark) {
                          return (
                            <td
                              key={rc.id}
                              title={`${r.name} · ${titleText} (${f.isoDate(day.day)}): ${mark.name}`}
                              className={`mark-cell border-b border-(color:--grid) px-0.5 py-1.5 text-center align-middle sm:px-1 ${divider}`}
                              style={{ "--c": mark.color } as React.CSSProperties}
                            >
                              <span className="inline-flex items-center justify-center">
                                <MarkIcon mark={mark} size="sm" />
                                <span className="sr-only">{mark.name}</span>
                              </span>
                            </td>
                          );
                        }

                        if (inRollCall) {
                          return (
                            <td
                              key={rc.id}
                              title={`${r.name} · ${titleText} (${f.isoDate(day.day)}): ${t("attendance.take.unmarked")}`}
                              className={`border-b border-(color:--grid) bg-surface px-0.5 py-1.5 text-center align-middle sm:px-1 text-xs text-faint transition-colors group-hover:bg-surface-hover ${divider}`}
                            >
                              <span aria-hidden>—</span>
                              <span className="sr-only">{t("attendance.take.unmarked")}</span>
                            </td>
                          );
                        }

                        return (
                          <td
                            key={rc.id}
                            className={`border-b border-(color:--grid) bg-ground/45 px-0.5 py-1.5 text-center align-middle sm:px-1 ${divider}`}
                          >
                            <span className="sr-only">{t("attendance.report.notInRollCall")}</span>
                          </td>
                        );
                      }),
                    )}
                  </tr>
                );
              }),
            ])}
          </tbody>

          <tfoot>
            <tr>
              <th
                scope="row"
                title={t("attendance.report.overall")}
                className="sticky bottom-0 start-0 z-30 w-[var(--name-col)] min-w-[var(--name-col)] max-w-[var(--name-col)] border-t-2 border-(color:--grid) bg-ground px-2 py-2 text-start text-xs font-bold text-ink-strong sm:px-3"
              >
                <span className="inline-grid w-full grid-cols-[minmax(0,1fr)] items-center gap-1.5 sm:grid-cols-[1.5rem_minmax(0,1fr)]">
                  <span className="hidden text-faint sm:inline" aria-hidden>
                    #
                  </span>
                  <span className="truncate">{t("attendance.report.averageShort")}</span>
                </span>
              </th>

              <td className="report-matrix-pin-edge bottom-0 z-30 w-[var(--rate-col)] min-w-[var(--rate-col)] max-w-[var(--rate-col)] border-t-2 border-e border-(color:--grid) bg-ground px-0.5 py-2 text-center text-xs sm:px-1.5">
                <RateValue t={t} value={overallAverage} levels={levels} compact />
              </td>

              {matrix.days.flatMap((day, dayIdx) =>
                day.rollCalls.map((rc, rcIdx) => {
                  const divider =
                    rcIdx === 0 ? (dayIdx > 0 ? "border-s border-s-(color:--grid-strong)" : "") : "border-s border-(color:--grid)";
                  const tone = rc.rate === null ? "text-faint" : FOOTER_BAND_TEXT[band(rc.rate, levels)];
                  return (
                    <td
                      key={rc.id}
                      className={`sticky bottom-0 z-20 border-t-2 border-(color:--grid) bg-ground px-0 py-2 text-center text-[0.625rem] font-semibold whitespace-nowrap ${divider} ${tone}`}
                    >
                      {rc.rate === null ? (
                        <>
                          <span aria-hidden>—</span>
                          <span className="sr-only">{t("attendance.report.noRate")}</span>
                        </>
                      ) : (
                        formatPercent(t, rc.rate)
                      )}
                    </td>
                  );
                }),
              )}
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}
