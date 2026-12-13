"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui";
import { Button } from "@/components/ui/button";
import {
  Calendar,
  CalendarDay,
  type CalendarDayState,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from "@/components/ui/calendar";
import {
  type CycleDayState,
  addMonths,
  createCalendarContext,
  cycleDayCount,
  getCalendarDayState,
  monthOfDay,
} from "@/lib/cycle-range-calendar";
import { type Cycle, cycleLabel } from "@/lib/cycles";
import { useI18n } from "@/lib/i18n/client";
import type { I18n } from "@/lib/i18n/core";
import { dayWeekday } from "@/lib/time";
import { Tip } from "@/components/ui/tooltip";

type Range = [string, string];

// The container width from which two months fit side by side.
const TWO_MONTHS_REM = 32;

function formatFullDay(day: string, { t, f }: Pick<I18n, "t" | "f">): string {
  return t("settings.cycles.fullDay", {
    weekday: f.weekday(dayWeekday(day), "long"),
    date: f.isoDate(day),
  });
}

const isoMonth = (day: string) => day.slice(0, 7);

/**
 * Airline-style two-month (collapsing to one month on narrow screens) range calendar for
 * adding or editing a facility Cycle: ui-sdk's Calendar in range mode. Submits canonical ISO
 * `first_day` and `last_day` hidden inputs, shades and blocks days belonging to other Cycles, and
 * prevents spans from crossing them.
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
  const { t, f, settings } = i18n;
  const initialRange: Range | null = cycle ? [cycle.firstDay, cycle.lastDay] : null;
  const initialMonth = isoMonth(cycle ? cycle.firstDay : today);

  const [range, setRange] = useState<Range | null>(initialRange);
  // The start of a range whose end is still being picked.
  const [anchor, setAnchor] = useState<string | null>(null);
  const [month, setMonth] = useState(initialMonth);
  const [months, setMonths] = useState<1 | 2>(1);
  // The calendar keeps the range in progress itself; a new key drops it.
  const [calendarKey, setCalendarKey] = useState(0);
  const [announcement, setAnnouncement] = useState("");

  const rootRef = useRef<HTMLDivElement>(null);

  // Before paint, so a wide editor opens on two months.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setMonths(entry.contentRect.width >= TWO_MONTHS_REM * rem ? 2 : 1);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const resetToInitial = useEffectEvent(() => {
    setRange(initialRange);
    setAnchor(null);
    setMonth(initialMonth);
    setCalendarKey((key) => key + 1);
    setAnnouncement("");
  });

  // A calendar is no form control, so nothing reports the form's reset: listen for it (a cancelled
  // one, as ActionForm does after a failed submit, keeps the selection).
  useEffect(() => {
    const form = rootRef.current?.closest("form");
    if (!form) return;
    const onReset = (e: Event) => {
      if (!e.defaultPrevented) resetToInitial();
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  const shown = anchor ? null : range;
  const calendar = createCalendarContext({
    today,
    selection: anchor ? { start: anchor, end: null } : { start: range?.[0] ?? null, end: range?.[1] ?? null },
    hoverDay: null,
    cycles,
    editingId: cycle?.id,
  });
  const completeRange = shown ? { firstDay: shown[0], lastDay: shown[1] } : null;

  const first = monthOfDay(`${month}-01`);
  const shownMonths = months === 2 ? [first, addMonths(first, 1)] : [first];
  const monthLabels = shownMonths.map((m) => f.monthYear(m.year, m.month));

  const handleClear = () => {
    setRange(null);
    setAnchor(null);
    setCalendarKey((key) => key + 1);
    setAnnouncement(t("settings.cycles.selectionClearedAnnouncement"));
  };

  return (
    <div ref={rootRef} role="group" aria-label={t("settings.cycles.calendarLabel")} className="w-full @container">
      <input type="hidden" name="first_day" value={anchor ?? range?.[0] ?? ""} />
      <input type="hidden" name="last_day" value={shown?.[1] ?? ""} />

      <div className="rounded-[var(--radius-card)] bg-surface p-3 shadow-[var(--shadow-card)]">
        <div className="mb-3 flex min-h-7 flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {completeRange ? (
              <>
                <span className="font-semibold text-ink-strong tabular-nums">{cycleLabel(i18n, completeRange)}</span>
                <Badge tone="pine">{t("settings.cycles.dayCount", { count: cycleDayCount(completeRange) })}</Badge>
              </>
            ) : anchor ? (
              <span className="font-medium text-ink tabular-nums">
                {t("settings.cycles.pickEndHint", { start: f.isoDate(anchor) })}
              </span>
            ) : (
              <span className="text-mute">{t("settings.cycles.pickStartHint")}</span>
            )}
          </div>
          {(anchor !== null || range !== null) && (
            <Button variant="ghost" onClick={handleClear} className="!px-2.5 !py-1 text-xs">
              {t("settings.cycles.clearSelection")}
            </Button>
          )}
        </div>

        <Calendar
          key={calendarKey}
          mode="range"
          value={shown}
          onValueChange={(next) => {
            const picked = Array.isArray(next) && next.length === 2 ? (next as Range) : null;
            setRange(picked);
            if (!picked) return;
            const pickedRange = { firstDay: picked[0], lastDay: picked[1] };
            setAnnouncement(
              t("settings.cycles.rangeSelectedAnnouncement", {
                range: cycleLabel(i18n, pickedRange),
                days: t("settings.cycles.dayCount", { count: cycleDayCount(pickedRange) }),
              }),
            );
          }}
          onAnchorChange={(start) => {
            setAnchor(start);
            if (start) setAnnouncement(t("settings.cycles.startSelectedAnnouncement", { date: formatFullDay(start, i18n) }));
          }}
          month={month}
          onMonthChange={setMonth}
          months={months}
          today={today}
          unavailable={calendar.blockingCycles.map((c) => ({ from: c.firstDay, to: c.lastDay }))}
          locale={settings.intlLocale}
          weekStartsOn={settings.weekStart % 7}
          showOutsideDays={false}
          className="relative"
        >
          <CalendarHeading className="sr-only">
            {t("settings.cycles.monthsVisibleAnnouncement", { months: monthLabels.join(", ") })}
          </CalendarHeading>
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between">
            <Tip label={t("settings.cycles.previousMonth")}>
              <CalendarPrevious
                aria-label={t("settings.cycles.previousMonth")}
                className="pointer-events-auto"
              />
            </Tip>
            <Tip label={t("settings.cycles.nextMonth")}>
              <CalendarNext
                aria-label={t("settings.cycles.nextMonth")}
                className="pointer-events-auto"
              />
            </Tip>
          </div>

          <div className="grid grid-cols-1 gap-5 @[32rem]:grid-cols-2">
            {monthLabels.map((label, offset) => (
              <div key={label} className="min-w-0">
                <h3 className="mb-2 flex h-8 items-center justify-center px-9 text-center text-sm font-bold text-ink-strong">
                  {label}
                </h3>
                <CalendarGrid offset={offset} aria-label={label} className="border-separate border-spacing-x-0 border-spacing-y-1">
                  <CalendarWeekdays>
                    {(index) => (
                      <CalendarWeekday index={index} aria-label={f.weekday(f.week[index], "long")} className="py-1">
                        {f.weekday(f.week[index], "short")}
                      </CalendarWeekday>
                    )}
                  </CalendarWeekdays>
                  <CalendarWeeks>
                    {(cell) => {
                      const day = getCalendarDayState(cell.date, calendar);
                      return (
                        <CalendarDay
                          value={cell.date}
                          aria-label={dayAriaLabel(day, i18n)}
                          onClick={(e) => {
                            if (e.currentTarget.getAttribute("aria-disabled") !== "true") return;
                            const reason = day.isOtherCycle ? t("settings.cycles.dayOtherCycle") : t("settings.cycles.daySpanBlocked");
                            setAnnouncement(
                              t("settings.cycles.blockedAnnouncement", { date: formatFullDay(cell.date, i18n), reason }),
                            );
                          }}
                          className={(state) => cellBandClass(state, day, anchor !== null)}
                        >
                          {(state) => (
                            <span className={dayPillClass(state, day, anchor !== null)}>
                              <span className="relative flex flex-col items-center leading-none">
                                <span>{f.number(day.dayOfMonth)}</span>
                                {state.today && (
                                  <span
                                    aria-hidden
                                    className={`mt-0.5 size-1 rounded-full ${state.rangeStart || state.rangeEnd ? "bg-on-pine" : "bg-pine"}`}
                                  />
                                )}
                              </span>
                            </span>
                          )}
                        </CalendarDay>
                      );
                    }}
                  </CalendarWeeks>
                </CalendarGrid>
              </div>
            ))}
          </div>
        </Calendar>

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

// The band behind a day: another Cycle's days, the chosen range, or the range being picked.
function cellBandClass(state: CalendarDayState, day: CycleDayState, picking: boolean): string {
  if (day.isOtherCycle) {
    return `bg-sunken ${day.isOtherCycleStart ? "rounded-s-lg" : ""} ${day.isOtherCycleEnd ? "rounded-e-lg" : ""}`;
  }
  if (!state.inRange || (state.rangeStart && state.rangeEnd)) return "";
  return `${picking ? "bg-pine-subtle" : "bg-pine-soft"} ${state.rangeStart ? "rounded-s-lg" : ""} ${
    state.rangeEnd ? "rounded-e-lg" : ""
  }`;
}

function dayPillClass(state: CalendarDayState, day: CycleDayState, picking: boolean): string {
  const base =
    "relative flex h-10 w-full items-center justify-center rounded-lg text-sm tabular-nums transition-colors group-focus-visible:z-10 group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-pine @[32rem]:h-9";

  if (state.rangeStart || (state.rangeEnd && !picking)) {
    return `${base} cursor-pointer bg-pine font-bold text-on-pine hover:bg-pine-hover`;
  }
  if (state.rangeEnd) {
    return `${base} cursor-pointer bg-pine-soft font-bold text-pine ring-1 ring-inset ring-pine-border`;
  }
  if (day.isOtherCycle) {
    return `${base} cursor-not-allowed text-faint line-through decoration-faint/60`;
  }
  if (state.disabled) {
    return `${base} cursor-not-allowed text-faint/55`;
  }
  const todayRing = state.today ? "font-bold ring-1 ring-inset ring-pine-border" : "";
  if (state.inRange) {
    return picking
      ? `${base} cursor-pointer font-medium text-pine hover:bg-pine-soft ${todayRing}`
      : `${base} cursor-pointer font-semibold text-pine hover:bg-pine-soft-hover ${todayRing}`;
  }
  return `${base} cursor-pointer text-ink hover:bg-sunken ${todayRing}`;
}

function dayAriaLabel(day: CycleDayState, i18n: Pick<I18n, "t" | "f">): string {
  const { t } = i18n;
  const parts = [formatFullDay(day.day, i18n)];
  if (day.isToday) parts.push(t("settings.cycles.today"));
  if (day.isOtherCycle) parts.push(t("settings.cycles.dayOtherCycle"));
  else if (day.isSpanBlocked) parts.push(t("settings.cycles.daySpanBlocked"));
  else if (day.isStart && day.isEnd) parts.push(t("settings.cycles.daySelectedSingle"));
  else if (day.isStart) parts.push(t("settings.cycles.daySelectedStart"));
  else if (day.isEnd) parts.push(t("settings.cycles.daySelectedEnd"));
  else if (day.isInRange) parts.push(t("settings.cycles.dayInRange"));
  return parts.join(", ");
}
