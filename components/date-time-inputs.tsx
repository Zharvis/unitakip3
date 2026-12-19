"use client";

import { useState } from "react";
import { ClockPicker } from "@/components/clock-picker";
import { CalendarDays } from "lucide-react";
import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from "@/components/ui/calendar";
import {
  DatePicker,
  DatePickerClear,
  DatePickerContent,
  DatePickerInput,
  DatePickerPreset,
  DatePickerTrigger,
} from "@/components/ui/date-picker";
import { TimeInput, createTimeInputController } from "@/components/ui/time-input";
import { useI18n } from "@/lib/i18n/client";
import { FACILITY_TIME_ZONE, localDayKey } from "@/lib/time";
import { Tip } from "@/components/ui/tooltip";
import { Field, useFieldControl } from "@/components/ui/field";

type FieldProps = {
  name?: string;
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null) => void;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
};

/**
 * A required date or time control outside any Field gets one of its own, so leaving it empty shows
 * the Field's error below it instead of the browser's bubble.
 */
function RequiredField({ required, children }: { required?: boolean; children: React.ReactNode }) {
  const inField = useFieldControl() !== null;
  return required && !inField ? <Field>{children}</Field> : children;
}

// "" and null both mean empty; `undefined` keeps the field uncontrolled.
const orNull = (v: string | null | undefined) => (v === undefined ? undefined : v || null);

export function DateField({
  value,
  defaultValue,
  onValueChange,
  min,
  max,
  autoFocus,
  className,
  "aria-label": ariaLabel,
  ...props
}: FieldProps & { min?: string; max?: string; autoFocus?: boolean }) {
  const { t, settings } = useI18n();
  const [today] = useState(() => localDayKey(new Date()));

  return (
    <RequiredField required={props.required}>
      <DatePicker
        {...props}
        value={orNull(value)}
        defaultValue={orNull(defaultValue)}
        onValueChange={(next) => onValueChange?.(typeof next === "string" ? next : null)}
        min={min || undefined}
        max={max || undefined}
        locale={settings.intlLocale}
        weekStartsOn={settings.weekStart % 7}
        timeZone={FACILITY_TIME_ZONE}
        today={today}
        fixedWeeks
        showOutsideDays
        presentation="auto"
      >
        <span className="relative inline-flex">
          <DatePickerInput aria-label={ariaLabel} data-autofocus={autoFocus ? "" : undefined} className={className} />
          <Tip label={t("input.openCalendar")}>
            <DatePickerTrigger aria-label={t("input.openCalendar")}>
              <CalendarDays aria-hidden />
            </DatePickerTrigger>
          </Tip>
        </span>
        <DatePickerContent aria-label={t("input.calendar")}>
          <div className="mb-1 flex items-center justify-between gap-2 ps-1.5">
            <CalendarHeading />
            <div className="flex">
              <Tip label={t("input.previousMonth")}>
                <CalendarPrevious aria-label={t("input.previousMonth")} />
              </Tip>
              <Tip label={t("input.nextMonth")}>
                <CalendarNext aria-label={t("input.nextMonth")} />
              </Tip>
            </div>
          </div>
          <CalendarGrid>
            <CalendarWeekdays>{(index) => <CalendarWeekday index={index} className="h-8" />}</CalendarWeekdays>
            <CalendarWeeks>{(cell) => <CalendarDay value={cell.date} />}</CalendarWeeks>
          </CalendarGrid>
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
            <DatePickerPreset value={today}>{t("input.today")}</DatePickerPreset>
            {!props.required && <DatePickerClear>{t("input.clear")}</DatePickerClear>}
          </div>
        </DatePickerContent>
      </DatePicker>
    </RequiredField>
  );
}

export function TimeField({
  value,
  defaultValue,
  onValueChange,
  unstyled,
  ...props
}: FieldProps & { min?: string; max?: string; unstyled?: boolean }) {
  const { settings } = useI18n();
  const [controller] = useState(() => createTimeInputController());
  return (
    <RequiredField required={props.required}>
      <span className={unstyled ? "contents" : "relative inline-flex"}>
        <TimeInput
          {...props}
          className={unstyled ? props.className : `pe-7 ${props.className ?? ""}`}
          controller={controller}
          unstyled={unstyled}
          value={orNull(value)}
          defaultValue={orNull(defaultValue)}
          onValueChange={(next) => onValueChange?.(next)}
          locale={settings.intlLocale}
        />
        <ClockPicker
          getValue={() => controller.getValue()}
          onPick={(time) => controller.setValue(time)}
          className={unstyled ? undefined : "absolute inset-y-0 end-0"}
        />
      </span>
    </RequiredField>
  );
}

/** Submits "YYYY-MM-DDTHH:mm" (facility-local) under `name`, or "" until both halves are set. */
export function DateTimeField({
  name,
  defaultValue = "",
  required,
  className,
  "aria-label": ariaLabel,
}: Omit<FieldProps, "value" | "onValueChange" | "defaultValue"> & { defaultValue?: string }) {
  const { t } = useI18n();
  const [defDate = "", defTime = ""] = defaultValue.split("T");
  const [date, setDate] = useState<string | null>(defDate || null);
  const [time, setTime] = useState<string | null>(defTime.slice(0, 5) || null);

  return (
    <RequiredField required={required}>
      <span className="inline-flex gap-1.5">
        <DateField
          defaultValue={defDate}
          onValueChange={setDate}
          required={required}
          className={className}
          aria-label={ariaLabel && t("input.dateOf", { label: ariaLabel })}
        />
        <TimeField
          defaultValue={defTime.slice(0, 5)}
          onValueChange={setTime}
          required={required}
          className={className}
          aria-label={ariaLabel && t("input.timeOf", { label: ariaLabel })}
        />
        {name && <input type="hidden" name={name} value={date && time ? `${date}T${time}` : ""} />}
      </span>
    </RequiredField>
  );
}
