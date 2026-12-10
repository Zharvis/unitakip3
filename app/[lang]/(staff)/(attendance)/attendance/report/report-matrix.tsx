"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Info } from "lucide-react";
import { pickerPanel, usePickerPopover } from "@/components/picker-popover";
import { useI18n } from "@/lib/i18n/client";
import { MarkIcon } from "@/modules/attendance/components/mark-icon";
import { RateValue } from "@/modules/attendance/components/rate-value";
import { band, formatPercent, type Band, type Levels } from "@/modules/attendance/rate";
import type { ReportSection } from "@/modules/attendance/report";
import type { ReportMatrix as ReportMatrixData } from "@/modules/attendance/report-matrix";
import {
  activeMatrixMarks,
  cellCoordKey,
  effectiveCellMark,
  isCellDirty,
  isCellEditable,
  shortcutKeyForMark,
  type MatrixCellCoord,
  type MatrixCellOverrides,
  type MatrixKeyEventInput,
  type MatrixKeyOutcome,
} from "@/modules/attendance/report-matrix-edit";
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

const EMPTY_OVERRIDES: MatrixCellOverrides = {};

/**
 * Scrolls `.report-matrix-scroll` just enough so `cell` stays clear of the sticky Student/Rate
 * columns, sticky Date/Title header rows, and sticky Average footer row (LTR & RTL safe).
 */
function ensureCellVisible(container: HTMLElement, cell: HTMLElement) {
  const cRect = container.getBoundingClientRect();
  const cellRect = cell.getBoundingClientRect();

  const innerLeft = cRect.left + container.clientLeft;
  const innerRight = innerLeft + container.clientWidth;
  const innerTop = cRect.top + container.clientTop;
  const innerBottom = innerTop + container.clientHeight;

  const thead = container.querySelector("thead");
  const tfoot = container.querySelector("tfoot");
  const pinEdge = container.querySelector("thead .report-matrix-pin-edge");

  const safeTop = thead ? Math.max(innerTop, thead.getBoundingClientRect().bottom) : innerTop;
  const safeBottom = tfoot ? Math.min(innerBottom, tfoot.getBoundingClientRect().top) : innerBottom;

  const isRtl = getComputedStyle(container).direction === "rtl";
  let safeLeft = innerLeft;
  let safeRight = innerRight;
  if (pinEdge) {
    const pinRect = pinEdge.getBoundingClientRect();
    if (isRtl) {
      safeRight = Math.min(innerRight, pinRect.left);
    } else {
      safeLeft = Math.max(innerLeft, pinRect.right);
    }
  }

  if (safeRight > safeLeft) {
    if (cellRect.left < safeLeft) {
      container.scrollLeft -= safeLeft - cellRect.left;
    } else if (cellRect.right > safeRight) {
      container.scrollLeft += cellRect.right - safeRight;
    }
  }

  if (safeBottom > safeTop) {
    if (cellRect.top < safeTop) {
      container.scrollTop -= safeTop - cellRect.top;
    } else if (cellRect.bottom > safeBottom) {
      container.scrollTop += cellRect.bottom - safeBottom;
    }
  }

  const after = cell.getBoundingClientRect();
  if (after.top < 0) {
    window.scrollBy({ top: after.top });
  } else if (after.bottom > window.innerHeight) {
    window.scrollBy({ top: after.bottom - window.innerHeight });
  }
}

/**
 * Spreadsheet-style Attendance Report matrix:
 * - Sticky start columns: Student (# + Name) and Attendance rate (XY%)
 * - Two-row grouped header: facility-local Date spanning that day's saved Roll calls, oldest -> newest;
 *   Roll call titles run vertically (bottom-to-top) so each column is only as wide as a mark
 * - Color-tinted mark cells matching each mark's configured colour and icon/code
 * - Optional Edit mode transforming the legend strip into an interactive mark bar and enabling
 *   cell selection & local edits
 * - Sticky bottom Average row with overall average and each Roll call's weighted rate
 * - Auto-scrolls horizontally to the latest Roll calls on mount and period changes
 */
export function ReportMatrix({
  matrix,
  sections,
  headed,
  levels,
  overallAverage,
  rollCallRates,
  period,
  titleId,
  isEditing = false,
  selectedCell = null,
  overrides = EMPTY_OVERRIDES,
  onSelectCell,
  onApplyMark,
  onCellKey,
}: {
  matrix: ReportMatrixData;
  sections: readonly ReportSection[];
  headed: boolean;
  levels: Levels;
  overallAverage: number | null;
  /** Each Roll call column's rate (the live preview's while editing). */
  rollCallRates: Readonly<Record<number, number | null>>;
  period: Period;
  titleId: number | null;
  isEditing?: boolean;
  selectedCell?: MatrixCellCoord | null;
  overrides?: MatrixCellOverrides;
  onSelectCell?: (coord: MatrixCellCoord) => void;
  onApplyMark?: (markId: number | null) => void;
  onCellKey?: (input: MatrixKeyEventInput) => MatrixKeyOutcome;
}) {
  const { t, f } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const captionId = useId();
  const [scrolledX, setScrolledX] = useState(false);
  const sameYear = period.from.slice(0, 4) === period.to.slice(0, 4);

  const markById = useMemo(() => new Map(matrix.marks.map((m) => [m.id, m])), [matrix.marks]);
  const activeMarks = useMemo(() => activeMatrixMarks(matrix.marks), [matrix.marks]);
  const rollCallById = useMemo(() => new Map(matrix.rollCalls.map((rc) => [rc.id, rc])), [matrix.rollCalls]);

  const { rowNumberByStudent, studentById } = useMemo(() => {
    const numMap = new Map<number, number>();
    const sMap = new Map<number, ReportSection["students"][number]>();
    let n = 0;
    for (const s of sections) {
      for (const r of s.students) {
        n += 1;
        numMap.set(r.studentId, n);
        sMap.set(r.studentId, r);
      }
    }
    return { rowNumberByStudent: numMap, studentById: sMap };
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

  const selectedStudent = selectedCell ? studentById.get(selectedCell.studentId) : undefined;
  const selectedRollCall = selectedCell ? rollCallById.get(selectedCell.rollCallId) : undefined;
  const selectedEditable = selectedCell ? isCellEditable(matrix, selectedCell) : false;
  const selectedEffectiveMark =
    selectedCell && selectedEditable ? effectiveCellMark(matrix, overrides, selectedCell) : undefined;

  const wasEditingRef = useRef(false);
  useEffect(() => {
    const prevEditing = wasEditingRef.current;
    wasEditingRef.current = isEditing;
    if (!isEditing || !selectedCell) return;
    const container = scrollRef.current;
    if (!container) return;
    const btn = container.querySelector<HTMLButtonElement>(
      `button[data-cell-coord="${cellCoordKey(selectedCell)}"]`,
    );
    if (!btn) return;
    if (document.activeElement !== btn) {
      btn.focus({ preventScroll: true });
    }
    if (prevEditing) {
      ensureCellVisible(container, btn);
    }
  }, [isEditing, selectedCell]);

  const [prevEditState, setPrevEditState] = useState({ isEditing, overrides });
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  if (isEditing !== prevEditState.isEditing || overrides !== prevEditState.overrides) {
    const wasEditing = prevEditState.isEditing;
    setPrevEditState({ isEditing, overrides });
    if (!isEditing || !wasEditing || !selectedCell || !selectedStudent || !selectedRollCall) {
      setLiveAnnouncement("");
    } else {
      const markName =
        selectedEffectiveMark !== undefined && selectedEffectiveMark !== null
          ? (markById.get(selectedEffectiveMark)?.name ?? t("attendance.take.unmarked"))
          : t("attendance.take.unmarked");
      const label = t("attendance.report.editCellLabel", {
        student: selectedStudent.name,
        rollCall: selectedRollCall.title ?? t("attendance.untitled"),
        date: f.isoDate(selectedRollCall.day),
        mark: markName,
      });
      setLiveAnnouncement(
        isCellDirty(matrix, overrides, selectedCell)
          ? t("attendance.report.editCellEdited", { label })
          : label,
      );
    }
  }

  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const container = scrollRef.current;
    const isRtl = container ? getComputedStyle(container).direction === "rtl" : false;
    const outcome = onCellKey?.({
      key: e.key,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      isComposing: e.nativeEvent.isComposing,
      isRtl,
    });
    if (!outcome || outcome.intent.type === "passthrough") return;

    e.preventDefault();
    e.stopPropagation();

    if (
      outcome.intent.type === "move" &&
      container &&
      outcome.session.selectedCell?.studentId === selectedCell?.studentId &&
      outcome.session.selectedCell?.rollCallId === selectedCell?.rollCallId
    ) {
      ensureCellVisible(container, e.currentTarget);
    }
  };

  return (
    <Card className="overflow-hidden !p-0">
      {/* Top strip while editing: the interactive mark bar. In view mode the legend sits behind the corner (i). */}
      {isEditing ? (
        <div
          role="toolbar"
          aria-label={t("attendance.report.editBarHint")}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-ground/60 px-3 py-2 sm:px-4 sm:py-2.5"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {activeMarks.map((m) => {
              const shortcut = shortcutKeyForMark(m);
              const shortcutBadge = shortcut.toUpperCase();
              const isActive = selectedEditable && selectedEffectiveMark === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={!selectedEditable}
                  aria-pressed={isActive}
                  aria-label={t("attendance.report.editMarkShortcut", {
                    name: m.name,
                    key: shortcutBadge,
                  })}
                  onClick={() => onApplyMark?.(m.id)}
                  style={{ "--c": m.color } as React.CSSProperties}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    isActive ? "mark-pill-on" : "mark-pill"
                  }`}
                >
                  <MarkIcon mark={m} size="sm" />
                  <span>{m.name}</span>
                  {shortcutBadge && (
                    <kbd
                      aria-hidden
                      className={`inline-flex h-4 min-w-4 items-center justify-center rounded px-1 font-sans text-[0.625rem] font-bold ${
                        isActive ? "bg-black/20 text-current" : "border border-line bg-surface/90 text-mute"
                      }`}
                    >
                      {shortcutBadge}
                    </kbd>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              disabled={!selectedEditable}
              aria-pressed={selectedEditable && selectedEffectiveMark === null}
              onClick={() => onApplyMark?.(null)}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                selectedEditable && selectedEffectiveMark === null
                  ? "bg-ink-strong text-surface shadow-[var(--shadow-card)]"
                  : "bg-sunken text-mute hover:bg-sunken-hover hover:text-ink"
              }`}
            >
              <span aria-hidden>—</span>
              <span>{t("attendance.take.unmarked")}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
            {selectedStudent && selectedRollCall ? (
              <>
                <span className="font-semibold text-ink">
                  {t("attendance.report.editCellContext", {
                    student: selectedStudent.name,
                    rollCall: selectedRollCall.title ?? t("attendance.untitled"),
                    date: f.isoDate(selectedRollCall.day),
                  })}
                </span>
                {!selectedEditable && <Badge tone="warn">{t("attendance.report.notInRollCall")}</Badge>}
              </>
            ) : (
              <span>{t("attendance.report.editBarHint")}</span>
            )}
          </div>
          <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {liveAnnouncement}
          </p>
        </div>
      ) : null}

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
                <MarkLegend marks={matrix.marks} rollCallCount={matrix.rollCalls.length} />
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
                        const coord: MatrixCellCoord = { studentId: r.studentId, rollCallId: rc.id };
                        const titleText = rc.title ?? t("attendance.untitled");

                        if (!isEditing) {
                          const inRollCall = studentCells !== undefined && rc.id in studentCells;
                          const markId = inRollCall ? studentCells[rc.id] : undefined;
                          const mark = markId !== undefined && markId !== null ? markById.get(markId) : undefined;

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
                        }

                        // Edit mode: interactive cell buttons (including "Not in Roll call" for inspection).
                        const effectiveMarkId = effectiveCellMark(matrix, overrides, coord);
                        const inRollCall = effectiveMarkId !== undefined;
                        const mark =
                          effectiveMarkId !== undefined && effectiveMarkId !== null
                            ? markById.get(effectiveMarkId)
                            : undefined;
                        const dirty = isCellDirty(matrix, overrides, coord);
                        const isSelected =
                          selectedCell?.studentId === r.studentId && selectedCell?.rollCallId === rc.id;

                        const markText = mark
                          ? mark.name
                          : inRollCall
                            ? t("attendance.take.unmarked")
                            : t("attendance.report.notInRollCall");
                        const baseLabel = t("attendance.report.editCellLabel", {
                          student: r.name,
                          rollCall: titleText,
                          date: f.isoDate(day.day),
                          mark: markText,
                        });
                        const ariaLabel = dirty
                          ? t("attendance.report.editCellEdited", { label: baseLabel })
                          : baseLabel;

                        const cellTone = mark
                          ? "mark-cell"
                          : inRollCall
                            ? "bg-surface text-xs text-faint transition-colors group-hover:bg-surface-hover"
                            : "bg-ground/45";

                        return (
                          <td
                            key={rc.id}
                            title={baseLabel}
                            className={`border-b border-(color:--grid) p-0 text-center align-middle ${divider} ${cellTone}`}
                            style={mark ? ({ "--c": mark.color } as React.CSSProperties) : undefined}
                          >
                            <button
                              type="button"
                              tabIndex={isSelected ? 0 : -1}
                              aria-label={ariaLabel}
                              aria-pressed={isSelected}
                              data-cell-coord={cellCoordKey(coord)}
                              onClick={() => onSelectCell?.(coord)}
                              onKeyDown={handleCellKeyDown}
                              className={`relative flex h-[var(--rc-col)] w-full cursor-pointer items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pine ${
                                dirty ? "report-matrix-cell-edited" : ""
                              } ${isSelected ? "report-matrix-cell-selected" : ""}`}
                            >
                              {mark ? (
                                <MarkIcon mark={mark} size="sm" />
                              ) : inRollCall ? (
                                <span aria-hidden>—</span>
                              ) : null}
                            </button>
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
                  const rcRate = rollCallRates[rc.id] ?? null;
                  const tone = rcRate === null ? "text-faint" : FOOTER_BAND_TEXT[band(rcRate, levels)];
                  return (
                    <td
                      key={rc.id}
                      className={`sticky bottom-0 z-20 border-t-2 border-(color:--grid) bg-ground px-0 py-2 text-center text-[0.625rem] font-semibold whitespace-nowrap ${divider} ${tone}`}
                    >
                      {rcRate === null ? (
                        <>
                          <span aria-hidden>—</span>
                          <span className="sr-only">{t("attendance.report.noRate")}</span>
                        </>
                      ) : (
                        formatPercent(t, rcRate)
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

/**
 * The mark legend behind an (i) in the matrix's top-start corner, where the column and row
 * headers meet: each mark's colour, icon or code and name, and how many Roll calls are shown.
 */
function MarkLegend({ marks, rollCallCount }: { marks: ReportMatrixData["marks"]; rollCallCount: number }) {
  const { t } = useI18n();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const anchorName = `--legend-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const onDone = useCallback(() => buttonRef.current?.focus({ preventScroll: true }), []);
  const onOpen = useCallback(() => {}, []);
  const { open, props } = usePickerPopover({
    id,
    anchorName,
    anchorRef: buttonRef,
    onDone,
    onOpen,
    label: t("attendance.report.legend"),
  });

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={id}
        popoverTargetAction="toggle"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("attendance.report.legend")}
        title={t("attendance.report.legend")}
        style={{ anchorName } as React.CSSProperties}
        className={`absolute top-1 start-1 inline-flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-sunken hover:text-ink ${
          open ? "bg-sunken text-pine" : "text-faint"
        }`}
      >
        <Info aria-hidden className="size-4" />
      </button>
      <div {...props} className={`${pickerPanel} w-max max-w-[min(20rem,calc(100vw-1rem))]`}>
        <ul className="flex flex-col gap-1.5 text-xs text-ink">
          {marks.map((m) => (
            <li key={m.id} className="flex items-center gap-2">
              <span
                aria-hidden
                className="mark-cell inline-flex size-5 shrink-0 items-center justify-center rounded-md"
                style={{ "--c": m.color } as React.CSSProperties}
              >
                <MarkIcon mark={m} size="sm" />
              </span>
              <span>{m.name}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2.5 border-t border-line pt-2 text-xs font-semibold text-mute">
          {t("attendance.report.rollCallCount", { count: rollCallCount })}
        </p>
      </div>
    </>
  );
}
