"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Badge, btn } from "@/components/ui";
import {
  type CalendarMonth,
  type Cycle,
  type CycleDayState,
  type CycleRangeSelection,
  addMonths,
  buildMonthWeeks,
  compareMonths,
  cycleDayCount,
  cycleLabel,
  ensureFocusableDay,
  getCalendarDayState,
  monthOfDay,
  moveCalendarFocus,
  otherCyclesFor,
  previewCalendarRange,
  selectCalendarDay,
  syncViewMonthForFocus,
} from "@/lib/cycles";
import { useI18n } from "@/lib/i18n/client";

function formatMonthTitle(month: CalendarMonth, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(month.year, month.month - 1, 1)),
  );
}

function formatFullDay(day: string, locale: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, date)));
}

function monthRangeAriaLabel(month: CalendarMonth, visibleCount: 1 | 2, locale: string): string {
  const first = formatMonthTitle(month, locale);
  if (visibleCount === 1) return first;
  return `${first}, ${formatMonthTitle(addMonths(month, 1), locale)}`;
}

/**
 * Airline-style two-month (collapsing to one month on narrow screens) range calendar for
 * adding or editing a facility Cycle. Submits canonical ISO `first_day` and `last_day` hidden
 * inputs, shades and blocks days belonging to other Cycles, and prevents spans from crossing them.
 */
export function CycleRangeCalendar({
  cycles,
  today,
  cycle,
}: {
  cycles: readonly Cycle[];
  today: string;
  cycle?: Cycle;
}) {
  const i18n = useI18n();
  const { t, f, locale, settings } = i18n;
  const isRtl = settings.dir === "rtl";
  const weekStart = settings.weekStart;
  const editingId = cycle?.id;

  const initialSelection: CycleRangeSelection = cycle
    ? { start: cycle.firstDay, end: cycle.lastDay }
    : { start: null, end: null };
  const initialDay = cycle ? cycle.firstDay : today;
  const initialMonth = monthOfDay(initialDay);

  const [selection, setSelection] = useState<CycleRangeSelection>(initialSelection);
  const [viewMonth, setViewMonth] = useState<CalendarMonth>(initialMonth);
  const [focusedDay, setFocusedDay] = useState<string>(initialDay);
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string>("");

  const rootRef = useRef<HTMLDivElement>(null);
  const secondMonthRef = useRef<HTMLDivElement>(null);
  const pendingFocusDayRef = useRef<string | null>(null);

  const visibleCount = (): 1 | 2 => {
    const el = secondMonthRef.current;
    if (!el) return 1;
    const visible = typeof el.checkVisibility === "function" ? el.checkVisibility() : el.offsetParent !== null;
    return visible ? 2 : 1;
  };

  // Sync programmatic focus when keyboard navigation changes focusedDay / viewMonth.
  useEffect(() => {
    const target = pendingFocusDayRef.current;
    if (!target) return;
    pendingFocusDayRef.current = null;
    const btnEl = rootRef.current?.querySelector<HTMLButtonElement>(`button[data-day="${target}"]`);
    btnEl?.focus();
  }, [focusedDay, viewMonth]);

  // Reset internal selection state if the enclosing <form> is explicitly reset (not cancelled).
  const resetToInitial = useEffectEvent(() => {
    setSelection(cycle ? { start: cycle.firstDay, end: cycle.lastDay } : { start: null, end: null });
    const startDay = cycle ? cycle.firstDay : today;
    setViewMonth(monthOfDay(startDay));
    setFocusedDay(startDay);
    setHoverDay(null);
    setAnnouncement("");
  });

  useEffect(() => {
    const form = rootRef.current?.closest("form");
    if (!form) return;
    const onReset = (e: Event) => {
      if (!e.defaultPrevented) resetToInitial();
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  // Keep the roving tabindex button inside the visible month if resized from 2 months down to 1.
  const clampFocusOnShrink = useEffectEvent(() => {
    if (visibleCount() === 1) {
      setFocusedDay((prev) => ensureFocusableDay(prev, viewMonth, 1));
    }
  });

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => clampFocusOnShrink());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const blockingCycles = otherCyclesFor(cycles, editingId);
  const preview = previewCalendarRange(selection, hoverDay, cycles, editingId);
  const secondMonth = addMonths(viewMonth, 1);

  // Determine the single roving-tabindex day inside the rendered grid(s).
  const focusInSecond = compareMonths(monthOfDay(focusedDay), secondMonth) === 0;
  const activeFocusDay = ensureFocusableDay(focusedDay, viewMonth, focusInSecond ? 2 : 1);

  const stepMonth = (delta: number) => {
    const count = visibleCount();
    const nextMonth = addMonths(viewMonth, delta);
    setViewMonth(nextMonth);
    setFocusedDay((prev) => ensureFocusableDay(prev, nextMonth, count));
    setAnnouncement(
      t("settings.cycles.monthsVisibleAnnouncement", {
        months: monthRangeAriaLabel(nextMonth, count, locale),
      }),
    );
  };

  const handleSelectDay = (day: string, state: CycleDayState) => {
    setFocusedDay(day);
    if (state.isDisabled) {
      const reason = state.isOtherCycle ? t("settings.cycles.dayOtherCycle") : t("settings.cycles.daySpanBlocked");
      setAnnouncement(t("settings.cycles.blockedAnnouncement", { date: formatFullDay(day, locale), reason }));
      return;
    }
    const next = selectCalendarDay(selection, day, cycles, editingId);
    setSelection(next);
    if (next.start !== null && next.end !== null) {
      const range = { firstDay: next.start, lastDay: next.end };
      const count = cycleDayCount(range);
      setAnnouncement(
        t("settings.cycles.rangeSelectedAnnouncement", {
          range: cycleLabel(i18n, range),
          days: t("settings.cycles.dayCount", { count }),
        }),
      );
      setHoverDay(null);
    } else if (next.start !== null) {
      setAnnouncement(t("settings.cycles.startSelectedAnnouncement", { date: formatFullDay(next.start, locale) }));
    }
  };

  const handleClear = () => {
    setSelection({ start: null, end: null });
    setHoverDay(null);
    setAnnouncement(t("settings.cycles.selectionClearedAnnouncement"));
  };

  const handleDayKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, day: string) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const nextDay = moveCalendarFocus(day, e.key, { weekStart, isRtl, shiftKey: e.shiftKey });
    if (!nextDay) return;
    e.preventDefault();
    pendingFocusDayRef.current = nextDay;
    setFocusedDay(nextDay);
    setViewMonth((prev) => syncViewMonthForFocus(prev, nextDay, visibleCount()));
    if (selection.start !== null && selection.end === null) setHoverDay(nextDay);
  };

  const completeRange =
    selection.start !== null && selection.end !== null
      ? { firstDay: selection.start, lastDay: selection.end }
      : null;

  return (
    <div ref={rootRef} role="group" aria-label={t("settings.cycles.calendarLabel")} className="w-full @container">
      <input type="hidden" name="first_day" value={selection.start ?? ""} />
      <input type="hidden" name="last_day" value={selection.end ?? ""} />

      <div className="rounded-[var(--radius-card)] bg-surface p-3 shadow-[var(--shadow-card)]">
        {/* Range summary readout + Clear control */}
        <div className="mb-3 flex min-h-7 flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {completeRange ? (
              <>
                <span className="font-semibold text-ink-strong tabular-nums">{cycleLabel(i18n, completeRange)}</span>
                <Badge tone="pine">
                  {t("settings.cycles.dayCount", { count: cycleDayCount(completeRange) })}
                </Badge>
              </>
            ) : selection.start ? (
              <span className="font-medium text-ink tabular-nums">
                {t("settings.cycles.pickEndHint", { start: f.isoDate(selection.start) })}
              </span>
            ) : (
              <span className="text-mute">{t("settings.cycles.pickStartHint")}</span>
            )}
          </div>
          {selection.start !== null && (
            <button
              type="button"
              onClick={handleClear}
              className={`${btn.ghost} !px-2.5 !py-1 text-xs`}
            >
              {t("settings.cycles.clearSelection")}
            </button>
          )}
        </div>

        {/* Airline-style two-month view (one month on narrow mobile, two side-by-side from 32rem) */}
        <div className="relative">
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between">
            <button
              type="button"
              aria-label={t("settings.cycles.previousMonth")}
              title={t("settings.cycles.previousMonth")}
              onClick={() => stepMonth(-1)}
              className={`${btn.ghostIcon} pointer-events-auto size-8`}
            >
              <ChevronLeft aria-hidden className="rtl:rotate-180" />
            </button>
            <button
              type="button"
              aria-label={t("settings.cycles.nextMonth")}
              title={t("settings.cycles.nextMonth")}
              onClick={() => stepMonth(1)}
              className={`${btn.ghostIcon} pointer-events-auto size-8`}
            >
              <ChevronRight aria-hidden className="rtl:rotate-180" />
            </button>
          </div>

          <div
            className="grid grid-cols-1 gap-5 @[32rem]:grid-cols-2"
            onMouseLeave={() => setHoverDay(null)}
          >
            <MonthGrid
              month={viewMonth}
              today={today}
              selection={selection}
              hoverDay={hoverDay}
              preview={preview}
              cycles={cycles}
              blockingCycles={blockingCycles}
              editingId={editingId}
              activeFocusDay={activeFocusDay}
              onSelectDay={handleSelectDay}
              onHoverDay={setHoverDay}
              onFocusDay={setFocusedDay}
              onDayKeyDown={handleDayKeyDown}
            />
            <div ref={secondMonthRef} className="hidden @[32rem]:block">
              <MonthGrid
                month={secondMonth}
                today={today}
                selection={selection}
                hoverDay={hoverDay}
                preview={preview}
                cycles={cycles}
                blockingCycles={blockingCycles}
                editingId={editingId}
                activeFocusDay={activeFocusDay}
                onSelectDay={handleSelectDay}
                onHoverDay={setHoverDay}
                onFocusDay={setFocusedDay}
                onDayKeyDown={handleDayKeyDown}
              />
            </div>
          </div>
        </div>

        {/* Compact key for today & other Cycles */}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-2.5 text-xs text-mute">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full bg-pine" />
            {t("settings.cycles.today")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-3 rounded bg-sunken ring-1 ring-line" />
            {t("settings.cycles.occupiedLegend")}
          </span>
        </div>

        <p aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement}
        </p>
      </div>
    </div>
  );
}

function MonthGrid({
  month,
  today,
  selection,
  hoverDay,
  preview,
  cycles,
  blockingCycles,
  editingId,
  activeFocusDay,
  onSelectDay,
  onHoverDay,
  onFocusDay,
  onDayKeyDown,
}: {
  month: CalendarMonth;
  today: string;
  selection: CycleRangeSelection;
  hoverDay: string | null;
  preview: { firstDay: string; lastDay: string } | null;
  cycles: readonly Cycle[];
  blockingCycles: readonly Cycle[];
  editingId?: number;
  activeFocusDay: string;
  onSelectDay: (day: string, state: CycleDayState) => void;
  onHoverDay: (day: string) => void;
  onFocusDay: (day: string) => void;
  onDayKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>, day: string) => void;
}) {
  const { t, f, locale, settings } = useI18n();
  const headingId = useId();
  const weeks = buildMonthWeeks(month, settings.weekStart);

  return (
    <div className="min-w-0">
      <h3
        id={headingId}
        className="mb-2 flex h-8 items-center justify-center px-9 text-center text-sm font-bold text-ink-strong"
      >
        {formatMonthTitle(month, locale)}
      </h3>
      <div role="grid" aria-labelledby={headingId}>
        <div role="row" className="grid grid-cols-7">
          {f.week.map((weekday) => (
            <div
              key={weekday}
              role="columnheader"
              aria-label={f.weekday(weekday, "long")}
              className="py-1 text-center text-xs font-bold text-mute"
            >
              {f.weekday(weekday, "short")}
            </div>
          ))}
        </div>

        {weeks.map((week, rowIdx) => (
          <div key={rowIdx} role="row" className="mt-1 grid grid-cols-7">
            {week.map((day, colIdx) => {
              if (!day) return <div key={`empty-${rowIdx}-${colIdx}`} role="gridcell" aria-hidden="true" />;

              const state = getCalendarDayState(day, { today, selection, hoverDay, cycles, editingId });
              const isBlockedStart = state.isOtherCycle && blockingCycles.some((c) => c.firstDay === day);
              const isBlockedEnd = state.isOtherCycle && blockingCycles.some((c) => c.lastDay === day);
              const cellClass = cellBandClass(state, preview, isBlockedStart, isBlockedEnd);
              const buttonClass = dayButtonClass(state);
              const label = dayAriaLabel(day, state, locale, t);

              return (
                <div
                  key={day}
                  role="gridcell"
                  aria-selected={state.isInRange || state.isStart || undefined}
                  className={cellClass}
                >
                  <button
                    type="button"
                    data-day={day}
                    tabIndex={day === activeFocusDay ? 0 : -1}
                    aria-label={label}
                    aria-disabled={state.isDisabled || undefined}
                    aria-current={state.isToday ? "date" : undefined}
                    onClick={() => onSelectDay(day, state)}
                    onMouseEnter={() => onHoverDay(day)}
                    onFocus={() => onFocusDay(day)}
                    onKeyDown={(e) => onDayKeyDown(e, day)}
                    className={buttonClass}
                  >
                    <span className="relative flex flex-col items-center leading-none">
                      <span>{f.number(state.dayOfMonth)}</span>
                      {state.isToday && (
                        <span
                          aria-hidden
                          className={`mt-0.5 size-1 rounded-full ${state.isStart || state.isEnd ? "bg-on-pine" : "bg-pine"}`}
                        />
                      )}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function cellBandClass(
  state: CycleDayState,
  preview: { firstDay: string; lastDay: string } | null,
  isBlockedStart: boolean,
  isBlockedEnd: boolean,
): string {
  if (state.isOtherCycle) {
    return `bg-sunken ${isBlockedStart ? "rounded-s-lg" : ""} ${isBlockedEnd ? "rounded-e-lg" : ""}`;
  }
  if (state.isInRange && !(state.isStart && state.isEnd)) {
    return `bg-pine-soft ${state.isStart ? "rounded-s-lg" : ""} ${state.isEnd ? "rounded-e-lg" : ""}`;
  }
  if (state.isInPreview && preview && preview.firstDay < preview.lastDay) {
    return `bg-pine-subtle ${state.isStart ? "rounded-s-lg" : ""} ${state.isPreviewEnd ? "rounded-e-lg" : ""}`;
  }
  return "";
}

function dayButtonClass(state: CycleDayState): string {
  const base =
    "relative flex h-10 @[32rem]:h-9 w-full items-center justify-center rounded-lg text-sm tabular-nums transition-colors focus-visible:z-10";

  if (state.isStart || state.isEnd) {
    return `${base} cursor-pointer bg-pine font-bold text-on-pine hover:bg-pine-hover`;
  }
  if (state.isPreviewEnd) {
    return `${base} cursor-pointer bg-pine-soft font-bold text-pine ring-1 ring-inset ring-pine-border`;
  }
  if (state.isOtherCycle) {
    return `${base} cursor-not-allowed text-faint line-through decoration-faint/60`;
  }
  if (state.isSpanBlocked) {
    return `${base} cursor-not-allowed text-faint/55`;
  }
  const todayRing = state.isToday ? "font-bold ring-1 ring-inset ring-pine-border" : "";
  if (state.isInRange) {
    return `${base} cursor-pointer font-semibold text-pine hover:bg-pine-soft-hover ${todayRing}`;
  }
  if (state.isInPreview) {
    return `${base} cursor-pointer font-medium text-pine hover:bg-pine-soft ${todayRing}`;
  }
  return `${base} cursor-pointer text-ink hover:bg-sunken ${todayRing}`;
}

function dayAriaLabel(
  day: string,
  state: CycleDayState,
  locale: string,
  t: ReturnType<typeof useI18n>["t"],
): string {
  const parts = [formatFullDay(day, locale)];
  if (state.isToday) parts.push(t("settings.cycles.today"));
  if (state.isOtherCycle) parts.push(t("settings.cycles.dayOtherCycle"));
  else if (state.isSpanBlocked) parts.push(t("settings.cycles.daySpanBlocked"));
  else if (state.isStart && state.isEnd) parts.push(t("settings.cycles.daySelectedSingle"));
  else if (state.isStart) parts.push(t("settings.cycles.daySelectedStart"));
  else if (state.isEnd) parts.push(t("settings.cycles.daySelectedEnd"));
  else if (state.isInRange) parts.push(t("settings.cycles.dayInRange"));
  return parts.join(", ");
}
