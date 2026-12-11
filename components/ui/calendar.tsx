import {
  Calendar,
  CalendarDay as UiCalendarDay,
  type CalendarDayState,
  CalendarGrid as UiCalendarGrid,
  CalendarHeading as UiCalendarHeading,
  CalendarNext as UiCalendarNext,
  CalendarPrevious as UiCalendarPrevious,
  CalendarWeekday as UiCalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from "@ui-sdk/react/calendar";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { btn } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export function CalendarHeading({ className, ...props }: React.ComponentProps<typeof UiCalendarHeading>) {
  return <UiCalendarHeading {...props} className={cx("text-sm font-bold text-ink-strong", className)} />;
}

/** Icon button to the month before. Give it an `aria-label` in the app's language. */
export function CalendarPrevious({ className, children, ...props }: React.ComponentProps<typeof UiCalendarPrevious>) {
  return (
    <UiCalendarPrevious {...props} className={cx(`${btn.ghostIcon} size-8`, className)}>
      {children ?? <ChevronLeft aria-hidden className="rtl:rotate-180" />}
    </UiCalendarPrevious>
  );
}

/** Icon button to the month after. Give it an `aria-label` in the app's language. */
export function CalendarNext({ className, children, ...props }: React.ComponentProps<typeof UiCalendarNext>) {
  return (
    <UiCalendarNext {...props} className={cx(`${btn.ghostIcon} size-8`, className)}>
      {children ?? <ChevronRight aria-hidden className="rtl:rotate-180" />}
    </UiCalendarNext>
  );
}

/** One month's table. Its columns are equal, whatever the weekday names' widths. */
export function CalendarGrid({ className, ...props }: React.ComponentProps<typeof UiCalendarGrid>) {
  return <UiCalendarGrid {...props} className={cx("w-full table-fixed", className)} />;
}

export function CalendarWeekday({ className, ...props }: React.ComponentProps<typeof UiCalendarWeekday>) {
  return <UiCalendarWeekday {...props} className={cx("p-0 text-center text-xs font-bold text-mute", className)} />;
}

const dayTone = (state: CalendarDayState) =>
  state.selected
    ? "cursor-pointer bg-pine font-bold text-on-pine hover:bg-pine-hover"
    : state.disabled
      ? "cursor-not-allowed text-faint/50"
      : state.today
        ? "cursor-pointer font-bold text-pine hover:bg-pine-soft"
        : state.outside
          ? "cursor-pointer text-faint hover:bg-sunken hover:text-mute"
          : "cursor-pointer font-medium text-ink hover:bg-sunken";

/**
 * A day's cell. Without children it draws the single-date look: a round day, pine when selected,
 * with a dot under today. The cell takes focus; the ring is drawn on what it holds (`group`).
 */
export function CalendarDay({ className, children, ...props }: React.ComponentProps<typeof UiCalendarDay>) {
  return (
    <UiCalendarDay {...props} className={cx("group p-0 text-center outline-none", className)}>
      {children ??
        ((state) => (
          <span
            className={`relative mx-auto my-px flex size-10 items-center justify-center rounded-full text-sm tabular-nums transition-colors group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-pine sm:size-9 ${dayTone(state)}`}
          >
            {state.label}
            {state.today && !state.selected && <span aria-hidden className="absolute bottom-1 size-1 rounded-full bg-pine" />}
          </span>
        ))}
    </UiCalendarDay>
  );
}

export { Calendar, CalendarWeekdays, CalendarWeeks };
export type { CalendarDayState };
