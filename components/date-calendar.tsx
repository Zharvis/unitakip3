"use client";

// The calendar popover behind <DateInput>: one month at a time in the app's language (month and
// weekday names, first day of the week from locales/<code>/locale.json), drawn from the design
// tokens instead of the browser's native date picker. A native `popover="auto"` in the top layer,
// so it sits above dialogs and drawers; anchored to its field with CSS Anchor Positioning, with a
// fixed-position fallback for browsers without it.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { btn } from "@/components/ui";
import {
  type CalendarMonth,
  addMonths,
  buildSixWeekGrid,
  compareMonths,
  monthOfDay,
  moveCalendarFocus,
} from "@/lib/cycle-range-calendar";
import { useI18n } from "@/lib/i18n/client";
import { dayWeekday, localDayKey } from "@/lib/time";

const supportsAnchor = () =>
  typeof CSS !== "undefined" &&
  CSS.supports("position-area", "block-end span-inline-end") &&
  CSS.supports("anchor-name", "--a") &&
  CSS.supports("position-anchor", "--a");

export function DateCalendar({
  id,
  anchorName,
  anchorRef,
  value,
  max,
  canClear,
  onPick,
  onDone,
  onOpenChange,
}: {
  id: string;
  /** CSS anchor name set on the field the popover hangs from. */
  anchorName: string;
  /** The same field, for the fixed-position fallback. */
  anchorRef: React.RefObject<HTMLElement | null>;
  /** Selected ISO day, or "" when empty/invalid. */
  value: string;
  max?: string;
  /** Offer "Clear" (optional fields that hold a date). */
  canClear: boolean;
  /** Called with the picked ISO day, or "" to clear. */
  onPick: (iso: string) => void;
  /** Called after the popover closes by pick or Escape, to return focus to the field. */
  onDone: () => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t, f, settings } = useI18n();
  const isRtl = settings.dir === "rtl";
  const headingId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);

  const [open, setOpen] = useState(false);
  const [today, setToday] = useState("");
  const [viewMonth, setViewMonth] = useState<CalendarMonth>({ year: 2000, month: 1 });
  const [focusedDay, setFocusedDay] = useState("");

  const position = useCallback(() => {
    const anchor = anchorRef.current;
    const pop = popoverRef.current;
    if (!anchor || !pop || supportsAnchor()) return;
    const rect = anchor.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    let left = isRtl ? rect.right - popRect.width : rect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - popRect.width - margin));
    let top = rect.bottom + gap;
    if (top + popRect.height > window.innerHeight - margin && rect.top - gap - popRect.height >= margin) {
      top = rect.top - gap - popRect.height;
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }, [anchorRef, isRtl]);

  const close = useCallback(
    (returnFocus: boolean) => {
      const pop = popoverRef.current;
      try {
        if (pop?.matches(":popover-open")) pop.hidePopover();
      } catch {
        // Already closed.
      }
      if (returnFocus) onDone();
    },
    [onDone],
  );

  // On open: start at the selected day (else today, kept within `max`) and move focus into the grid.
  const latest = useRef({ value, max, onOpenChange });
  useEffect(() => {
    latest.current = { value, max, onOpenChange };
  });
  useEffect(() => {
    const pop = popoverRef.current;
    if (!pop) return;
    const onToggle = (e: Event) => {
      const isOpen = (e as ToggleEvent).newState === "open";
      setOpen(isOpen);
      latest.current.onOpenChange?.(isOpen);
      if (!isOpen) return;
      const now = localDayKey(new Date());
      const { value: v, max: m } = latest.current;
      const start = v || (m && now > m ? m : now);
      setToday(now);
      setFocusedDay(start);
      setViewMonth(monthOfDay(start));
      focusPending.current = true;
    };
    pop.addEventListener("toggle", onToggle);
    return () => pop.removeEventListener("toggle", onToggle);
  }, [position]);

  useEffect(() => {
    if (!open) return;
    position();
    const onReposition = () => position();
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, position]);

  useEffect(() => {
    if (!focusPending.current || !open) return;
    focusPending.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`button[data-day="${focusedDay}"]`)?.focus({ preventScroll: true });
  }, [open, focusedDay, viewMonth]);

  const moveTo = (day: string) => {
    focusPending.current = true;
    setFocusedDay(day);
    setViewMonth(monthOfDay(day));
  };

  const stepMonth = (delta: number) => {
    const next = addMonths(viewMonth, delta);
    setViewMonth(next);
    // Keep the roving tab stop inside the month on show.
    setFocusedDay((prev) => {
      const day = Math.min(Number(prev.slice(8)) || 1, 28);
      return `${next.year}-${String(next.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    });
  };

  const pick = (iso: string) => {
    onPick(iso);
    close(true);
  };

  const isDisabled = (day: string) => max !== undefined && max !== "" && day > max;
  const fullDay = (day: string) => t("input.fullDay", { weekday: f.weekday(dayWeekday(day), "long"), date: f.isoDate(day) });

  const days = open ? buildSixWeekGrid(viewMonth, settings.weekStart) : [];
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));

  return (
    <div
      ref={popoverRef}
      id={id}
      popover="auto"
      role="dialog"
      aria-label={t("input.calendar")}
      style={{ positionAnchor: anchorName } as React.CSSProperties}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close(true);
        }
      }}
      // Inside a <label>, a click on the panel's empty space would otherwise focus the field.
      onClick={(e) => {
        if (!(e.target as Element).closest("button")) e.preventDefault();
      }}
      onBlur={(e) => {
        if (open && e.relatedTarget && !popoverRef.current?.contains(e.relatedTarget as Node)) close(false);
      }}
      className="date-popover w-[19rem] rounded-[var(--radius-room)] border-0 bg-surface p-3 text-sm font-normal text-ink shadow-[var(--shadow-lift)] sm:w-[17.5rem]"
    >
      {open && (
        <>
          <div className="mb-1 flex items-center justify-between gap-2 ps-1.5">
            <h2 id={headingId} aria-live="polite" className="text-sm font-bold text-ink-strong">
              {f.monthYear(viewMonth.year, viewMonth.month)}
            </h2>
            <div className="flex">
              <button
                type="button"
                aria-label={t("input.previousMonth")}
                title={t("input.previousMonth")}
                onClick={() => stepMonth(-1)}
                className={`${btn.ghostIcon} size-8`}
              >
                <ChevronLeft aria-hidden className="rtl:rotate-180" />
              </button>
              <button
                type="button"
                aria-label={t("input.nextMonth")}
                title={t("input.nextMonth")}
                onClick={() => stepMonth(1)}
                className={`${btn.ghostIcon} size-8`}
              >
                <ChevronRight aria-hidden className="rtl:rotate-180" />
              </button>
            </div>
          </div>

          <div ref={gridRef} role="grid" aria-labelledby={headingId}>
            <div role="row" className="grid grid-cols-7">
              {f.week.map((weekday) => (
                <div
                  key={weekday}
                  role="columnheader"
                  aria-label={f.weekday(weekday, "long")}
                  className="flex h-8 items-center justify-center text-xs font-bold text-mute"
                >
                  {f.weekday(weekday, "short")}
                </div>
              ))}
            </div>
            {weeks.map((week) => (
              <div key={week[0]} role="row" className="grid grid-cols-7">
                {week.map((day) => {
                  const inMonth = compareMonths(monthOfDay(day), viewMonth) === 0;
                  const selected = day === value;
                  const isToday = day === today;
                  const disabled = isDisabled(day);
                  const tone = selected
                    ? "cursor-pointer bg-pine font-bold text-on-pine hover:bg-pine-hover"
                    : disabled
                      ? "cursor-not-allowed text-faint/50"
                      : isToday
                        ? "cursor-pointer font-bold text-pine hover:bg-pine-soft"
                        : inMonth
                          ? "cursor-pointer font-medium text-ink hover:bg-sunken"
                          : "cursor-pointer text-faint hover:bg-sunken hover:text-mute";
                  return (
                    <div key={day} role="gridcell" aria-selected={selected} className="flex justify-center py-px">
                      <button
                        type="button"
                        data-day={day}
                        tabIndex={day === focusedDay ? 0 : -1}
                        aria-label={isToday ? `${fullDay(day)}, ${t("input.today")}` : fullDay(day)}
                        aria-disabled={disabled || undefined}
                        aria-current={isToday ? "date" : undefined}
                        onClick={() => !disabled && pick(day)}
                        onFocus={() => setFocusedDay(day)}
                        onKeyDown={(e) => {
                          if (e.altKey || e.ctrlKey || e.metaKey) return;
                          const next = moveCalendarFocus(day, e.key, {
                            weekStart: settings.weekStart,
                            isRtl,
                            shiftKey: e.shiftKey,
                          });
                          if (!next) return;
                          e.preventDefault();
                          moveTo(next);
                        }}
                        className={`relative flex size-10 items-center justify-center rounded-full text-sm tabular-nums transition-colors sm:size-9 ${tone}`}
                      >
                        {f.number(Number(day.slice(8)))}
                        {isToday && !selected && (
                          <span aria-hidden className="absolute bottom-1 size-1 rounded-full bg-pine" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
            <button
              type="button"
              disabled={today !== "" && isDisabled(today)}
              onClick={() => pick(today)}
              className={`${btn.ghost} !px-2.5 !py-1 text-pine-link hover:text-pine`}
            >
              {t("input.today")}
            </button>
            {canClear && (
              <button type="button" onClick={() => pick("")} className={`${btn.ghost} !px-2.5 !py-1`}>
                {t("input.clear")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
