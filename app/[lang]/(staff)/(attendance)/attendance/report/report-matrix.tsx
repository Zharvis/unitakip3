"use client";

import Link from "next/link";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { MarkIcon } from "@/modules/attendance/components/mark-icon";
import { RateValue } from "@/modules/attendance/components/rate-value";
import { band, formatPercent, type Band, type Levels } from "@/modules/attendance/rate";
import type { ReportMatrix as ReportMatrixData, ReportSection } from "@/modules/attendance/report-model";
import {
  activeMarks as activeMarksOf,
  cellView,
  isEditing,
  preview,
  shortcutKeyForMark,
  type MatrixCellCoord,
  type MatrixKeyEventInput,
  type ReportEditState,
} from "@/modules/attendance/report-matrix-edit";
import { studentHref, type Period } from "@/modules/attendance/report-period";
import { Badge, Card, Dot } from "@/components/ui";
import { Toggle } from "@/components/ui/toggle";
import { Toolbar } from "@/components/ui/toolbar";
import type { MatrixKeyOutcome } from "./use-report-edit-session";
import { ScrollArea } from "@/components/ui/scroll-area";
import { usePart, usePrimitive, type PartProps, type PrimitiveHandle } from "@ui-sdk/react/primitive";
import { reportGrid } from "./report-grid";
import { useCellTips } from "@/components/cell-tips";
import { dayWeekday } from "@/lib/time";

/** "04.12.2026" -> "04.12", "2026-12-04" -> "12-04": the facility date format minus its year. */
function withoutYear(date: string) {
  return date.replace(/^\d{4}\D|\D\d{4}$/, "");
}

const FOOTER_BAND_TEXT: Record<Band, string> = {
  green: "text-ok",
  yellow: "text-warn",
  red: "text-danger",
};

/** A cell's `data-cell-coord`, for finding its button to focus. */
const coordAttr = (coord: MatrixCellCoord) => `${coord.studentId}:${coord.rollCallId}`;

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
 * - Two-row grouped header: facility-local short weekday and Date spanning that day's saved Roll
 *   calls, oldest -> newest; Roll call titles run vertically (bottom-to-top) so each column is only
 *   as wide as a mark, and a long title wraps (widening its column) rather than being cut off
 * - Color-tinted mark cells matching each mark's configured colour and icon/code
 * - A mark legend strip above the matrix, which Edit mode turns into an interactive mark bar, enabling
 *   cell selection & local edits
 * - Sticky bottom Average row with overall average and each Roll call's weighted rate
 * - Auto-scrolls horizontally to the latest Roll calls on mount and period changes
 */
export function ReportMatrix({
  session,
  headed,
  levels,
  overallAverage: loadedOverallAverage,
  rollCallRates: loadedRollCallRates,
  period,
  titleId,
  onSelectCell,
  onApplyMark,
  onCellKey,
}: {
  /**
   * The Report's edit session: the matrix and its sections, and while editing its selection,
   * pending edits and the live preview the matrix then shows.
   */
  session: ReportEditState;
  headed: boolean;
  levels: Levels;
  /**
   * The overall rate as loaded. The session doesn't hold it (nor `rollCallRates`): the page has
   * them from the loaded Report, which the export menu uses too, so only the preview is derived here.
   */
  overallAverage: number | null;
  /** Each Roll call column's rate as loaded. */
  rollCallRates: Readonly<Record<number, number | null>>;
  period: Period;
  titleId: number | null;
  onSelectCell?: (coord: MatrixCellCoord) => void;
  onApplyMark?: (markId: number | null) => void;
  onCellKey?: (input: MatrixKeyEventInput) => MatrixKeyOutcome;
}) {
  const { t, f } = useI18n();
  const { matrix, selectedCell, overrides } = session;
  const editing = isEditing(session);
  const scrollRef = useRef<HTMLDivElement>(null);
  const captionId = useId();
  const [scrolledX, setScrolledX] = useState(false);
  const sameYear = period.from.slice(0, 4) === period.to.slice(0, 4);

  const live = useMemo(() => preview(session), [session]);
  const sections = live ? live.sections : session.sections;
  const overallAverage = live ? live.overallAverage : loadedOverallAverage;
  const rollCallRates = live ? live.rollCallRates : loadedRollCallRates;

  const activeMarks = useMemo(() => activeMarksOf(matrix.marks), [matrix.marks]);
  const rollCallById = useMemo(() => new Map(matrix.rollCalls.map((rc) => [rc.id, rc])), [matrix.rollCalls]);

  const { rowNumberByStudent, studentById, studentIds } = useMemo(() => {
    const numMap = new Map<number, number>();
    const sMap = new Map<number, ReportSection["students"][number]>();
    const ids: number[] = [];
    for (const s of sections) {
      for (const r of s.students) {
        ids.push(r.studentId);
        numMap.set(r.studentId, ids.length);
        sMap.set(r.studentId, r);
      }
    }
    return { rowNumberByStudent: numMap, studentById: sMap, studentIds: ids };
  }, [sections]);
  const colByRollCall = useMemo(() => new Map(matrix.rollCalls.map((rc, i) => [rc.id, i])), [matrix.rollCalls]);

  const { tipHandlers, clearTips, tooltip: cellTooltip } = useCellTips();
  const grid = usePrimitive(reportGrid, {
    editing,
    rows: studentIds.length,
    cols: matrix.rollCalls.length,
    onMove: (cell, reason) => {
      const studentId = studentIds[cell.row];
      const rollCall = matrix.rollCalls[cell.col];
      if (reason !== "imperative" && studentId !== undefined && rollCall) {
        onSelectCell?.({ studentId, rollCallId: rollCall.id });
      }
    },
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const isRtl = getComputedStyle(el).direction === "rtl";
    el.scrollLeft = isRtl ? -el.scrollWidth : el.scrollWidth;
    setScrolledX(Math.abs(el.scrollLeft) > 1);
  }, [matrix.rollCalls.length, period.from, period.to, titleId]);

  const handleScroll = () => {
    clearTips();
    const el = scrollRef.current;
    if (!el) return;
    const next = Math.abs(el.scrollLeft) > 1;
    setScrolledX((prev) => (prev === next ? prev : next));
  };

  const selectedStudent = selectedCell ? studentById.get(selectedCell.studentId) : undefined;
  const selectedRollCall = selectedCell ? rollCallById.get(selectedCell.rollCallId) : undefined;
  const selectedView = selectedCell ? cellView(session, selectedCell) : null;
  const selectedEditable = selectedView?.editable ?? false;
  const selectedEffectiveMark = selectedEditable ? (selectedView?.mark ?? null) : undefined;

  const placeRef = useRef({ rowNumberByStudent, colByRollCall });
  useEffect(() => {
    placeRef.current = { rowNumberByStudent, colByRollCall };
  });

  const wasEditingRef = useRef(false);
  useEffect(() => {
    const prevEditing = wasEditingRef.current;
    wasEditingRef.current = editing;
    if (!editing || !selectedCell) return;
    const container = scrollRef.current;
    if (!container) return;
    const row = placeRef.current.rowNumberByStudent.get(selectedCell.studentId);
    const col = placeRef.current.colByRollCall.get(selectedCell.rollCallId);
    if (row === undefined || col === undefined) return;
    grid.api.grid.focus({ row: row - 1, col });
    const btn = container.querySelector<HTMLButtonElement>(
      `button[data-cell-coord="${coordAttr(selectedCell)}"]`,
    );
    if (btn && prevEditing) {
      ensureCellVisible(container, btn);
    }
  }, [editing, selectedCell, grid]);

  const [prevEditState, setPrevEditState] = useState({ editing, overrides });
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  if (editing !== prevEditState.editing || overrides !== prevEditState.overrides) {
    const wasEditing = prevEditState.editing;
    setPrevEditState({ editing, overrides });
    if (!editing || !wasEditing || !selectedCell || !selectedStudent || !selectedRollCall) {
      setLiveAnnouncement("");
    } else {
      const markName = selectedEffectiveMark?.name ?? t("attendance.take.unmarked");
      const label = t("attendance.report.editCellLabel", {
        student: selectedStudent.name,
        rollCall: selectedRollCall.title ?? t("attendance.untitled"),
        date: f.isoDate(selectedRollCall.day),
        mark: markName,
      });
      setLiveAnnouncement(
        selectedView?.dirty
          ? t("attendance.report.editCellEdited", { label })
          : label,
      );
    }
  }

  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const container = scrollRef.current;
    const outcome = onCellKey?.({
      key: e.key,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      isComposing: e.nativeEvent.isComposing,
    });
    if (!outcome || outcome.intent.type === "passthrough") return;

    e.preventDefault();
    e.stopPropagation();

    if (
      outcome.intent.type === "move" &&
      container &&
      outcome.selectedCell?.studentId === selectedCell?.studentId &&
      outcome.selectedCell?.rollCallId === selectedCell?.rollCallId
    ) {
      ensureCellVisible(container, e.currentTarget);
    }
  };

  // The cells are memoized, so they get one pair of handlers that never changes.
  const handlers = useRef({ onSelectCell, handleCellKeyDown });
  useEffect(() => {
    handlers.current = { onSelectCell, handleCellKeyDown };
  });
  const selectCell = useCallback((coord: MatrixCellCoord) => handlers.current.onSelectCell?.(coord), []);
  const cellKeyDown = useCallback((e: React.KeyboardEvent<HTMLButtonElement>) => handlers.current.handleCellKeyDown(e), []);

  return (
    <Card className="overflow-hidden !p-0">
      {/* Top strip: the mark legend, or while editing the interactive mark bar. */}
      {editing ? (
        <Toolbar
          aria-label={t("attendance.report.editBarHint")}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-ground/60 px-3 py-2 sm:px-4 sm:py-2.5"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {activeMarks.map((m) => {
              const shortcutBadge = shortcutKeyForMark(m).toUpperCase();
              const isActive = selectedEditable && selectedEffectiveMark?.id === m.id;
              return (
                <Toggle
                  key={m.id}
                  disabled={!selectedEditable}
                  pressed={isActive}
                  onPressedChange={() => onApplyMark?.(m.id)}
                  aria-label={t("attendance.report.editMarkShortcut", {
                    name: m.name,
                    key: shortcutBadge,
                  })}
                  style={{ "--c": m.color } as React.CSSProperties}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors data-disabled:opacity-45 ${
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
                </Toggle>
              );
            })}
            <Toggle
              disabled={!selectedEditable}
              pressed={selectedEditable && selectedEffectiveMark === null}
              onPressedChange={() => onApplyMark?.(null)}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-sunken px-2.5 py-1 text-xs font-semibold text-mute transition-colors hover:bg-sunken-hover hover:text-ink data-disabled:opacity-45 data-pressed:bg-ink-strong data-pressed:text-surface data-pressed:shadow-[var(--shadow-card)]"
            >
              <span aria-hidden>—</span>
              <span>{t("attendance.take.unmarked")}</span>
            </Toggle>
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
        </Toolbar>
      ) : (
        <MarkLegend marks={matrix.marks} rollCallCount={matrix.rollCalls.length} />
      )}

      <ScrollArea
        axis="both"
        viewportRef={scrollRef}
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        onScroll={handleScroll}
        data-scrolled-x={scrolledX ? "true" : undefined}
        viewportClassName="report-matrix-scroll max-h-[calc(100dvh-13.5rem)] md:max-h-[min(75vh,46rem)] overscroll-x-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pine"
      >
        <GridTable handle={grid} {...tipHandlers} className="w-max border-separate [&_tr>:last-child]:border-e border-spacing-0 text-sm tabular-nums">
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
                data-tip={t("attendance.report.rate")}
                className="report-matrix-pin-edge top-0 z-30 w-[var(--rate-col)] min-w-[var(--rate-col)] max-w-[var(--rate-col)] border-b border-e border-(color:--grid) bg-surface px-1 py-2 align-bottom text-center text-xs font-bold text-mute whitespace-nowrap sm:px-2"
              >
                {t("attendance.report.rateShort")}
              </th>

              {matrix.days.map((day, dayIdx) => (
                <th
                  key={day.day}
                  scope="colgroup"
                  colSpan={day.rollCalls.length}
                  className={`sticky top-0 z-20 h-[var(--date-row-h)] border-b border-(color:--grid) bg-ground px-0 py-0.5 text-center text-[0.6875rem] leading-none font-bold text-mute whitespace-nowrap ${
                    dayIdx > 0 ? "border-s border-s-(color:--grid-strong)" : ""
                  }`}
                >
                  <span className="block font-semibold">{f.weekday(dayWeekday(day.day), "short")}</span>
                  {sameYear ? (
                    <span className="block" data-tip={f.isoDate(day.day)}>
                      {withoutYear(f.isoDate(day.day))}
                    </span>
                  ) : (
                    <span className="block">{f.isoDate(day.day)}</span>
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
                      className={`sticky top-[var(--date-row-h)] z-20 h-[var(--rc-head-h)] min-w-[var(--rc-col)] border-b border-(color:--grid) bg-surface px-0 py-1.5 text-center align-bottom text-[0.6875rem] leading-tight font-semibold text-ink sm:text-xs ${divider}`}
                    >
                      {/*
                        Turned a quarter anticlockwise: reads bottom-to-top, start aligned to the body.
                        A title too long for the header wraps onto another line (widening the column).
                      */}
                      <Link
                        href={`/attendance/${rc.publicId}`}
                        data-tip={`${titleText} · ${f.dateTime(rc.startedAt)}`}
                        className="inline-block max-h-[calc(var(--rc-head-h)-0.75rem)] align-bottom rotate-180 [overflow-wrap:break-word] rounded px-0.5 py-1 [writing-mode:vertical-rl] transition-colors hover:bg-surface-hover hover:text-pine"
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
                            href={studentHref(r.publicId, { period, titleId })}
                            data-tip={r.name}
                            data-tip-overflow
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

                        const view = cellView(session, coord);

                        if (!editing) {
                          const inRollCall = view.editable;
                          const mark = view.mark ?? undefined;

                          if (mark) {
                            return (
                              <td
                                key={rc.id}
                                data-tip={`${r.name} · ${titleText} (${f.isoDate(day.day)}): ${mark.name}`}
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
                                data-tip={`${r.name} · ${titleText} (${f.isoDate(day.day)}): ${t("attendance.take.unmarked")}`}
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
                              className={`report-matrix-not-in border-b border-(color:--grid) px-0.5 py-1.5 text-center align-middle sm:px-1 ${divider}`}
                            >
                              <span className="sr-only">{t("attendance.report.notInRollCall")}</span>
                            </td>
                          );
                        }

                        // Edit mode: interactive cell buttons (including "Not in Roll call" for inspection).
                        const markText = view.mark
                          ? view.mark.name
                          : view.editable
                            ? t("attendance.take.unmarked")
                            : t("attendance.report.notInRollCall");
                        const baseLabel = t("attendance.report.editCellLabel", {
                          student: r.name,
                          rollCall: titleText,
                          date: f.isoDate(day.day),
                          mark: markText,
                        });

                        return (
                          <EditCell
                            key={rc.id}
                            studentId={r.studentId}
                            rollCallId={rc.id}
                            row={currentNum - 1}
                            col={colByRollCall.get(rc.id) ?? 0}
                            mark={view.mark ?? null}
                            inRollCall={view.editable}
                            dirty={view.dirty}
                            selected={view.selected}
                            tip={baseLabel}
                            label={view.dirty ? t("attendance.report.editCellEdited", { label: baseLabel }) : baseLabel}
                            divider={divider}
                            onSelect={selectCell}
                            onKeyDown={cellKeyDown}
                          />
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
                data-tip={t("attendance.report.overall")}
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
        </GridTable>
      </ScrollArea>
      {cellTooltip}
    </Card>
  );
}

function GridTable({ handle, ...props }: PartProps<"table"> & { handle: PrimitiveHandle<typeof reportGrid> }) {
  return usePart(handle, "root", {}, props, "table");
}

/**
 * One cell of the matrix in Edit mode: a grid cell's button that selects it, pressed while
 * selected. Memoized: a move of the selection renders the two cells it touches, not the whole matrix.
 */
const EditCell = memo(function EditCell({
  studentId,
  rollCallId,
  row,
  col,
  mark,
  inRollCall,
  dirty,
  selected,
  tip,
  label,
  divider,
  onSelect,
  onKeyDown,
}: {
  studentId: number;
  rollCallId: number;
  row: number;
  col: number;
  mark: ReportMatrixData["marks"][number] | null;
  inRollCall: boolean;
  dirty: boolean;
  selected: boolean;
  tip: string;
  label: string;
  divider: string;
  onSelect: (coord: MatrixCellCoord) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const cellTone = mark
    ? "mark-cell"
    : inRollCall
      ? "bg-surface text-xs text-faint transition-colors group-hover:bg-surface-hover"
      : "report-matrix-not-in";
  const coord = coordAttr({ studentId, rollCallId });
  const button = {
    type: "button",
    "aria-label": label,
    "aria-pressed": selected,
    onClick: () => onSelect({ studentId, rollCallId }),
    "data-cell-coord": coord,
    onKeyDown,
    className: `relative flex h-[var(--rc-col)] w-full cursor-pointer items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pine ${
      dirty ? "report-matrix-cell-edited" : ""
    } ${selected ? "report-matrix-cell-selected" : ""}`,
    children: mark ? <MarkIcon mark={mark} size="sm" /> : inRollCall ? <span aria-hidden>—</span> : null,
  } as const;
  const cell = usePart(reportGrid, "cell", { id: coord, row, col }, button, "button");
  return (
    <td
      data-tip={tip}
      className={`border-b border-(color:--grid) p-0 text-center align-middle ${divider} ${cellTone}`}
      style={mark ? ({ "--c": mark.color } as React.CSSProperties) : undefined}
    >
      {cell}
    </td>
  );
});

/**
 * The mark legend in a strip above the matrix, as the PDF export has it: each mark's colour, icon
 * or code and name, what an unmarked cell and a cell outside its Roll call look like, and how many
 * Roll calls are shown.
 */
function MarkLegend({ marks, rollCallCount }: { marks: ReportMatrixData["marks"]; rollCallCount: number }) {
  const { t } = useI18n();
  const swatch = "inline-flex size-5 shrink-0 items-center justify-center rounded-md";
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line bg-ground/60 px-3 py-2 sm:px-4">
      <ul aria-label={t("attendance.report.legend")} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink">
        {marks.map((m) => (
          <li key={m.id} className="flex items-center gap-1.5">
            <span aria-hidden className={`mark-cell ${swatch}`} style={{ "--c": m.color } as React.CSSProperties}>
              <MarkIcon mark={m} size="sm" />
            </span>
            <span>{m.name}</span>
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span aria-hidden className={`${swatch} border border-line bg-surface text-faint`}>
            —
          </span>
          <span>{t("attendance.take.unmarked")}</span>
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className={`report-matrix-not-in ${swatch}`} />
          <span>{t("attendance.report.notInRollCall")}</span>
        </li>
      </ul>
      <p className="text-xs font-semibold text-mute">{t("attendance.report.rollCallCount", { count: rollCallCount })}</p>
    </div>
  );
}
