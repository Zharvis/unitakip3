// Pure, client-safe model for Core Cycles (see docs/CONTEXT.md, "Cycle"):
// validation, localized date-range labels, current/upcoming vs past partitioning, exact
// period-matching helpers, and airline-style range-calendar selection/blocking helpers.
// Server-side reads and admin writes live in lib/cycles-server.ts.
import { UserError, str } from "@/lib/action";
import type { I18n } from "@/lib/i18n/core";
import { isDayKey } from "@/lib/time";

/** Inclusive facility-local day range ("YYYY-MM-DD", Europe/Berlin) of one Cycle. */
export type CycleRange = { firstDay: string; lastDay: string };

/** One scheduled facility Cycle, identified by its database id and inclusive day bounds. */
export type Cycle = CycleRange & { id: number };

/** Validates and normalizes `firstDay` and `lastDay` ("YYYY-MM-DD") for persistence. */
export function validateCycleRange(firstDay: string, lastDay: string): { first_day: string; last_day: string } {
  const first_day = firstDay.trim();
  const last_day = lastDay.trim();
  if (!isDayKey(first_day) || !isDayKey(last_day)) throw new UserError("errors.invalidDays");
  if (last_day < first_day) throw new UserError("errors.cycleOrder");
  return { first_day, last_day };
}

/** Reads and validates `first_day` and `last_day` from an add/edit Cycle form. Throws `UserError`. */
export function cycleFromForm(form: FormData): { first_day: string; last_day: string } {
  return validateCycleRange(str(form, "first_day"), str(form, "last_day"));
}

/** Formats a Cycle as a single localized date (when single-day) or a localized date range. */
export function cycleLabel({ t, f }: Pick<I18n, "t" | "f">, cycle: CycleRange): string {
  return cycle.firstDay === cycle.lastDay
    ? f.isoDate(cycle.firstDay)
    : t("cycles.days", { from: f.isoDate(cycle.firstDay), to: f.isoDate(cycle.lastDay) });
}

/** Whether `day` ("YYYY-MM-DD", facility-local) falls within `cycle` (inclusive). */
export function isCycleCoveringDay(cycle: CycleRange, day: string): boolean {
  return cycle.firstDay <= day && day <= cycle.lastDay;
}

/** Returns the Cycle covering `day` ("YYYY-MM-DD", facility-local), or `null` when none covers it. */
export function cycleCoveringDay<C extends CycleRange>(cycles: readonly C[], day: string): C | null {
  return cycles.find((c) => isCycleCoveringDay(c, day)) ?? null;
}

/**
 * Splits `cycles` relative to `today` ("YYYY-MM-DD", facility-local) into:
 * - `currentAndUpcoming`: `lastDay >= today`, sorted ascending by `firstDay`
 * - `past`: `lastDay < today`, sorted newest-first by `firstDay`
 */
export function partitionCycles<C extends CycleRange>(
  cycles: readonly C[],
  today: string,
): { currentAndUpcoming: C[]; past: C[] } {
  const currentAndUpcoming: C[] = [];
  const past: C[] = [];
  for (const cycle of cycles) {
    if (cycle.lastDay >= today) currentAndUpcoming.push(cycle);
    else past.push(cycle);
  }
  currentAndUpcoming.sort((a, b) => a.firstDay.localeCompare(b.firstDay));
  past.sort((a, b) => b.firstDay.localeCompare(a.firstDay));
  return { currentAndUpcoming, past };
}

/** Returns a copy of `cycles` ordered newest-first by `firstDay`. */
export function cyclesNewestFirst<C extends Pick<Cycle, "firstDay">>(cycles: readonly C[]): C[] {
  return [...cycles].sort((a, b) => b.firstDay.localeCompare(a.firstDay));
}

/** Returns the Cycle matching `period` (`firstDay === from && lastDay === to`) exactly, or `null`. */
export function matchingCycle<C extends CycleRange>(cycles: readonly C[], period: { from: string; to: string }): C | null {
  return cycles.find((c) => c.firstDay === period.from && c.lastDay === period.to) ?? null;
}

// ── Airline-style range-calendar model ─────────────────────────

/** Year and 1-based calendar month (`1` = January … `12` = December). */
export type CalendarMonth = { year: number; month: number };

const pad2 = (n: number) => String(n).padStart(2, "0");

function dayParts(day: string): [number, number, number] {
  const [y, m, d] = day.split("-").map(Number);
  return [y, m, d];
}

function dayToUtcMs(day: string): number {
  const [y, m, d] = dayParts(day);
  return Date.UTC(y, m - 1, d);
}

function daysInMonth({ year, month }: CalendarMonth): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatDay(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Extracts the calendar month (`1..12`) of a `"YYYY-MM-DD"` facility day. */
export function monthOfDay(day: string): CalendarMonth {
  const [year, month] = dayParts(day);
  return { year, month };
}

/** Shifts a calendar month by `delta` months (positive or negative). */
export function addMonths(month: CalendarMonth, delta: number): CalendarMonth {
  const total = month.year * 12 + (month.month - 1) + delta;
  const year = Math.floor(total / 12);
  const m = (((total % 12) + 12) % 12) + 1;
  return { year, month: m };
}

/** Compares two calendar months (`< 0` when `a` precedes `b`, `0` when equal, `> 0` otherwise). */
export function compareMonths(a: CalendarMonth, b: CalendarMonth): number {
  return (a.year - b.year) * 12 + (a.month - b.month);
}

/** ISO weekday number (`1` = Monday … `7` = Sunday) for a `"YYYY-MM-DD"` calendar day. */
export function weekdayOfDay(day: string): number {
  return ((new Date(dayToUtcMs(day)).getUTCDay() + 6) % 7) + 1;
}

/** Shifts a `"YYYY-MM-DD"` calendar day by `deltaDays` calendar days. */
export function shiftDay(day: string, deltaDays: number): string {
  const [y, m, d] = dayParts(day);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

/** Shifts a `"YYYY-MM-DD"` calendar day by `deltaMonths` months, clamping to the target month's end. */
export function shiftDayByMonths(day: string, deltaMonths: number): string {
  const [, , d] = dayParts(day);
  const target = addMonths(monthOfDay(day), deltaMonths);
  return formatDay(target.year, target.month, Math.min(d, daysInMonth(target)));
}

/** Inclusive day count of a Cycle range (`1` for a single-day Cycle). */
export function cycleDayCount(range: CycleRange): number {
  return Math.round((dayToUtcMs(range.lastDay) - dayToUtcMs(range.firstDay)) / 86_400_000) + 1;
}

/** Builds 7-column week rows for `month` aligned to `weekStart` (`1` = Monday … `7` = Sunday). */
export function buildMonthWeeks(month: CalendarMonth, weekStart = 1): (string | null)[][] {
  const firstDay = formatDay(month.year, month.month, 1);
  const leading = (weekdayOfDay(firstDay) - weekStart + 7) % 7;
  const total = daysInMonth(month);
  const cells: (string | null)[] = Array<string | null>(leading).fill(null);
  for (let d = 1; d <= total; d++) cells.push(formatDay(month.year, month.month, d));
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/**
 * Interactive range-selection state:
 * - `{ start: null, end: null }`: nothing selected yet
 * - `{ start, end: null }`: start day picked, awaiting end day
 * - `{ start, end }`: complete inclusive range (`start <= end`)
 */
export type CycleRangeSelection = { start: string | null; end: string | null };

/** Returns all Cycles that block selection (excluding the Cycle currently being edited, if any). */
export function otherCyclesFor<C extends Pick<Cycle, "id">>(cycles: readonly C[], editingId?: number): C[] {
  return editingId === undefined ? [...cycles] : cycles.filter((c) => c.id !== editingId);
}

/** Whether `range` overlaps at least one inclusive Cycle range in `cycles`. */
export function rangeOverlapsCycles(range: CycleRange, cycles: readonly CycleRange[]): boolean {
  return cycles.some((c) => c.firstDay <= range.lastDay && range.firstDay <= c.lastDay);
}

/** Computes whether `day` is blocked because it belongs to another Cycle or would cross one. */
export function isDayBlocked(
  day: string,
  selection: CycleRangeSelection,
  blockingCycles: readonly CycleRange[],
): { isOtherCycle: boolean; isSpanBlocked: boolean; isDisabled: boolean } {
  const isOtherCycle = blockingCycles.some((c) => isCycleCoveringDay(c, day));
  const isSpanBlocked =
    !isOtherCycle &&
    selection.start !== null &&
    selection.end === null &&
    day > selection.start &&
    rangeOverlapsCycles({ firstDay: selection.start, lastDay: day }, blockingCycles);
  return { isOtherCycle, isSpanBlocked, isDisabled: isOtherCycle || isSpanBlocked };
}

/**
 * Transitions the airline-style range selection when clicking `day`:
 * - blocked/span-crossing clicks are ignored
 * - idle or completed selections start a new selection (`{ start: day, end: null }`)
 * - clicking before `start` restarts `start` at `day`
 * - clicking `day >= start` (including `day === start`) completes `{ start, end: day }`
 */
export function selectCalendarDay(
  selection: CycleRangeSelection,
  day: string,
  cycles: readonly Cycle[],
  editingId?: number,
): CycleRangeSelection {
  const blocking = otherCyclesFor(cycles, editingId);
  if (isDayBlocked(day, selection, blocking).isDisabled) return selection;
  if (selection.start === null || selection.end !== null) return { start: day, end: null };
  if (day < selection.start) return { start: day, end: null };
  return { start: selection.start, end: day };
}

/** Live hover-preview span when picking an end day over a valid `hoverDay >= start`. */
export function previewCalendarRange(
  selection: CycleRangeSelection,
  hoverDay: string | null,
  cycles: readonly Cycle[],
  editingId?: number,
): CycleRange | null {
  if (selection.start === null || selection.end !== null || hoverDay === null || hoverDay < selection.start) {
    return null;
  }
  const blocking = otherCyclesFor(cycles, editingId);
  if (isDayBlocked(hoverDay, selection, blocking).isDisabled) return null;
  return { firstDay: selection.start, lastDay: hoverDay };
}

/** Visual and interactive state for one day cell in the Cycle range calendar. */
export type CycleDayState = {
  day: string;
  dayOfMonth: number;
  isToday: boolean;
  isOtherCycle: boolean;
  isSpanBlocked: boolean;
  isDisabled: boolean;
  isStart: boolean;
  isEnd: boolean;
  isInRange: boolean;
  isPreviewEnd: boolean;
  isInPreview: boolean;
};

/** Derives all display and accessibility flags for one day cell in the Cycle range calendar. */
export function getCalendarDayState(
  day: string,
  {
    today,
    selection,
    hoverDay,
    cycles,
    editingId,
  }: {
    today: string;
    selection: CycleRangeSelection;
    hoverDay: string | null;
    cycles: readonly Cycle[];
    editingId?: number;
  },
): CycleDayState {
  const blocking = otherCyclesFor(cycles, editingId);
  const { isOtherCycle, isSpanBlocked, isDisabled } = isDayBlocked(day, selection, blocking);
  const preview = previewCalendarRange(selection, hoverDay, cycles, editingId);
  const isStart = selection.start === day;
  const isEnd = selection.end === day;
  const isInRange = selection.start !== null && selection.end !== null && selection.start <= day && day <= selection.end;
  const isInPreview = preview !== null && preview.firstDay <= day && day <= preview.lastDay;
  const isPreviewEnd = preview !== null && preview.lastDay === day;

  return {
    day,
    dayOfMonth: Number(day.slice(8, 10)),
    isToday: day === today,
    isOtherCycle,
    isSpanBlocked,
    isDisabled,
    isStart,
    isEnd,
    isInRange,
    isPreviewEnd,
    isInPreview,
  };
}

/**
 * Resolves a keyboard navigation key inside the calendar grid (`Arrow*`, `Home`, `End`,
 * `PageUp`, `PageDown`) to the next focused `"YYYY-MM-DD"` day, or `null` for other keys.
 */
export function moveCalendarFocus(
  focusedDay: string,
  key: string,
  { weekStart = 1, isRtl = false, shiftKey = false }: { weekStart?: number; isRtl?: boolean; shiftKey?: boolean } = {},
): string | null {
  const dir = isRtl ? -1 : 1;
  switch (key) {
    case "ArrowLeft":
      return shiftDay(focusedDay, -dir);
    case "ArrowRight":
      return shiftDay(focusedDay, dir);
    case "ArrowUp":
      return shiftDay(focusedDay, -7);
    case "ArrowDown":
      return shiftDay(focusedDay, 7);
    case "Home":
      return shiftDay(focusedDay, -((weekdayOfDay(focusedDay) - weekStart + 7) % 7));
    case "End":
      return shiftDay(focusedDay, 6 - ((weekdayOfDay(focusedDay) - weekStart + 7) % 7));
    case "PageUp":
      return shiftDayByMonths(focusedDay, shiftKey ? -12 : -1);
    case "PageDown":
      return shiftDayByMonths(focusedDay, shiftKey ? 12 : 1);
    default:
      return null;
  }
}

/** Keeps the leading visible month aligned so `focusedDay` sits inside the rendered 1- or 2-month window. */
export function syncViewMonthForFocus(
  viewMonth: CalendarMonth,
  focusedDay: string,
  visibleMonthCount: 1 | 2,
): CalendarMonth {
  const target = monthOfDay(focusedDay);
  if (compareMonths(target, viewMonth) < 0) return target;
  const lastVisible = addMonths(viewMonth, visibleMonthCount - 1);
  if (compareMonths(target, lastVisible) > 0) return addMonths(target, -(visibleMonthCount - 1));
  return viewMonth;
}

/** Ensures a roving-tabindex day belongs to the currently visible month window. */
export function ensureFocusableDay(
  focusedDay: string,
  viewMonth: CalendarMonth,
  visibleMonthCount: 1 | 2,
): string {
  const m = monthOfDay(focusedDay);
  const lastVisible = addMonths(viewMonth, visibleMonthCount - 1);
  if (compareMonths(m, viewMonth) >= 0 && compareMonths(m, lastVisible) <= 0) return focusedDay;
  return formatDay(viewMonth.year, viewMonth.month, 1);
}
