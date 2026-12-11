"use client";

// The calendar popover behind <DateInput>: one month at a time in the app's language (month and
// weekday names, first day of the week from locales/<code>/locale.json), drawn from the design
// tokens. The grid, its keys and the popover are ui-sdk's Calendar and Popover.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Calendar,
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from "@/components/ui/calendar";
import { PopoverContent } from "@/components/ui/popover";
import { useI18n } from "@/lib/i18n/client";
import { dayWeekday } from "@/lib/time";

type Props = {
  /** Selected ISO day, or "" when empty/invalid. */
  value: string;
  max?: string;
  /** Today in the facility's time zone, read as the popover opens. */
  today: string;
  /** Offer "Clear" (optional fields that hold a date). */
  canClear: boolean;
  /** Called with the picked ISO day, or "" to clear. The field closes the popover. */
  onPick: (iso: string) => void;
};

/** Goes inside the field's `Popover`. `anchor` is the field it hangs from, `finalFocus` where focus returns. */
export function DateCalendar({
  anchor,
  finalFocus,
  ...props
}: Props & Pick<React.ComponentProps<typeof PopoverContent>, "anchor" | "finalFocus">) {
  const { t } = useI18n();
  return (
    <PopoverContent
      aria-label={t("input.calendar")}
      anchor={anchor}
      finalFocus={finalFocus}
      initialFocus='[data-slot="calendar-day"][tabindex="0"]'
      className="p-0"
    >
      <CalendarPanel {...props} />
    </PopoverContent>
  );
}

function CalendarPanel({ value, max, today, canClear, onPick }: Props) {
  const { t, f, settings } = useI18n();
  // Starts at the selected day, else today, kept within `max`.
  const [month, setMonth] = useState(() => (value || (max && today > max ? max : today)).slice(0, 7));
  const [year, monthOfYear] = month.split("-").map(Number);
  const fullDay = (day: string) => t("input.fullDay", { weekday: f.weekday(dayWeekday(day), "long"), date: f.isoDate(day) });

  return (
    <div
      className="w-[19rem] p-3 sm:w-[17.5rem]"
      // Inside a <label>, a click on the panel's empty space would otherwise focus the field.
      onClick={(e) => {
        if (!(e.target as Element).closest("button")) e.preventDefault();
      }}
    >
      <Calendar
        value={value || null}
        onValueChange={(day) => onPick(typeof day === "string" ? day : "")}
        month={month}
        onMonthChange={setMonth}
        max={max || undefined}
        today={today}
        locale={settings.code}
        weekStartsOn={settings.weekStart % 7}
        fixedWeeks
        showOutsideDays
      >
        <div className="mb-1 flex items-center justify-between gap-2 ps-1.5">
          <CalendarHeading>{f.monthYear(year, monthOfYear)}</CalendarHeading>
          <div className="flex">
            <CalendarPrevious aria-label={t("input.previousMonth")} title={t("input.previousMonth")} />
            <CalendarNext aria-label={t("input.nextMonth")} title={t("input.nextMonth")} />
          </div>
        </div>
        <CalendarGrid aria-label={f.monthYear(year, monthOfYear)}>
          <CalendarWeekdays>
            {(index) => (
              <CalendarWeekday index={index} aria-label={f.weekday(f.week[index], "long")} className="h-8">
                {f.weekday(f.week[index], "short")}
              </CalendarWeekday>
            )}
          </CalendarWeekdays>
          <CalendarWeeks>
            {(cell) => (
              <CalendarDay
                value={cell.date}
                aria-label={cell.date === today ? `${fullDay(cell.date)}, ${t("input.today")}` : fullDay(cell.date)}
                // The calendar reports no change for the day already chosen; a press on it still finishes.
                onClick={() => {
                  if (cell.date === value) onPick(value);
                }}
              />
            )}
          </CalendarWeeks>
        </CalendarGrid>
      </Calendar>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
        <Button
          variant="ghost"
          disabled={Boolean(max) && today > max!}
          onClick={() => onPick(today)}
          className="!px-2.5 !py-1 text-pine-link hover:text-pine"
        >
          {t("input.today")}
        </Button>
        {canClear && (
          <Button variant="ghost" onClick={() => onPick("")} className="!px-2.5 !py-1">
            {t("input.clear")}
          </Button>
        )}
      </div>
    </div>
  );
}
