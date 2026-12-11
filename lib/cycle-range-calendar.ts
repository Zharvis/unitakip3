// Pure, client-safe model for the airline-style two-month Cycle range calendar: month arithmetic,
// non-overlapping blocking and the precomputed per-render cell context. The grid, the selection
// and the keyboard are ui-sdk's Calendar.
import { type Cycle, type CycleRange, isCycleCoveringDay } from "@/lib/cycles";

/** Year and 1-based calendar month (`1` = January … `12` = December). */
export type CalendarMonth = { year: number; month: number };

function dayParts(day: string): [number, number, number] {
  const [y, m, d] = day.split("-").map(Number);
  return [y, m, d];
}

function dayToUtcMs(day: string): number {
  const [y, m, d] = dayParts(day);
  return Date.UTC(y, m - 1, d);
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

/** Inclusive day count of a Cycle range (`1` for a single-day Cycle). */
export function cycleDayCount(range: CycleRange): number {
  return Math.round((dayToUtcMs(range.lastDay) - dayToUtcMs(range.firstDay)) / 86_400_000) + 1;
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

/** Live hover-preview span when picking an end day over a valid `hoverDay >= start`. */
export function previewCalendarRange(
  selection: CycleRangeSelection,
  hoverDay: string | null,
  blockingCycles: readonly CycleRange[],
): CycleRange | null {
  if (selection.start === null || selection.end !== null || hoverDay === null || hoverDay < selection.start) {
    return null;
  }
  if (isDayBlocked(hoverDay, selection, blockingCycles).isDisabled) return null;
  return { firstDay: selection.start, lastDay: hoverDay };
}

/** Precomputed calendar context shared across every day cell in a render. */
export type CalendarContext = {
  today: string;
  selection: CycleRangeSelection;
  blockingCycles: readonly CycleRange[];
  preview: CycleRange | null;
};

/** Precomputes `blockingCycles` and `preview` once per render for the range-calendar grid. */
export function createCalendarContext({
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
}): CalendarContext {
  const blockingCycles = otherCyclesFor(cycles, editingId);
  return {
    today,
    selection,
    blockingCycles,
    preview: previewCalendarRange(selection, hoverDay, blockingCycles),
  };
}

/** Visual and interactive state for one day cell in the Cycle range calendar. */
export type CycleDayState = {
  day: string;
  dayOfMonth: number;
  isToday: boolean;
  isOtherCycle: boolean;
  isOtherCycleStart: boolean;
  isOtherCycleEnd: boolean;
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
  { today, selection, blockingCycles, preview }: CalendarContext,
): CycleDayState {
  const { isOtherCycle, isSpanBlocked, isDisabled } = isDayBlocked(day, selection, blockingCycles);
  const blockingCycle = isOtherCycle ? blockingCycles.find((c) => isCycleCoveringDay(c, day)) : undefined;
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
    isOtherCycleStart: blockingCycle?.firstDay === day,
    isOtherCycleEnd: blockingCycle?.lastDay === day,
    isSpanBlocked,
    isDisabled,
    isStart,
    isEnd,
    isInRange,
    isPreviewEnd,
    isInPreview,
  };
}
