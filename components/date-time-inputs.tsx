"use client";

// Date/time inputs in the app's language. ui-sdk's Date Picker and Time Input write dates and
// times as the browser's `Intl` does for the page's language; these show the formats configured in
// locales/<code>/locale.json instead (e.g. DD.MM.YYYY, 24h HH:mm or MM/DD/YYYY, 12h) and read
// lenient typing ("1.2.2026", "830"), while submitting the same ISO-style values ("YYYY-MM-DD",
// "HH:mm", "YYYY-MM-DDTHH:mm") under `name` via a hidden input. So each is a ui-sdk Input with a
// Popover beside it: the calendar (date-calendar.tsx) or the clock (time-picker.tsx).

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { CalendarDays, Clock } from "lucide-react";
import { DateCalendar } from "@/components/date-calendar";
import { TimePicker } from "@/components/time-picker";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { useI18n } from "@/lib/i18n/client";
import { localDayKey, zonedParts } from "@/lib/time";

type FieldProps = {
  /** Submitted under this name (ISO format). Omit for a purely controlled field. */
  name?: string;
  /** Controlled value (ISO). The field follows it when it changes. */
  value?: string;
  /** Initial value (ISO); also restored on form reset. */
  defaultValue?: string;
  /** Called with the ISO value whenever it changes ("" when empty/invalid). */
  onValue?: (iso: string) => void;
  required?: boolean;
  max?: string;
  autoFocus?: boolean;
  className?: string;
  "aria-label"?: string;
};

const trigger =
  "absolute inset-y-0 end-0 flex cursor-pointer items-center px-2 text-faint transition-colors hover:text-ink data-open:text-pine";

/** Shared text-field state: display text, parsed value, validity and form-reset handling. */
function useMaskedField(
  { value, defaultValue = "", onValue }: FieldProps,
  parse: (text: string) => string | null,
  format: (iso: string) => string,
  invalidMessage: string,
) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(() => format(value ?? defaultValue));

  // Follow a controlled value when it changes from outside.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== undefined && value !== prevValue) {
    setPrevValue(value);
    setText(format(value));
  }

  const parsed = text.trim() === "" ? "" : parse(text);

  useEffect(() => {
    ref.current?.setCustomValidity(parsed === null ? invalidMessage : "");
  }, [parsed, invalidMessage]);

  const onValueRef = useRef(onValue);
  useEffect(() => {
    onValueRef.current = onValue;
  });
  useEffect(() => {
    onValueRef.current?.(parsed ?? "");
  }, [parsed]);

  const input = {
    ref,
    type: "text",
    inputMode: "numeric",
    autoComplete: "off",
    value: text,
    // What a form reset returns to; the Input reports it through `onValueChange` like typing.
    defaultValue: format(defaultValue),
    onValueChange: setText,
    // Tidy up lenient input ("1.2.2026", "830") once the user leaves the field.
    onBlur: () => {
      if (parsed) setText(format(parsed));
    },
  } as const;

  return { ref, input, text, setText, parsed };
}

export function DateInput(props: FieldProps) {
  const { name, required, max, autoFocus, className = "" } = props;
  const { t, f, settings } = useI18n();
  const { ref, input, text, setText, parsed } = useMaskedField(
    props,
    f.parseDate,
    f.isoDate,
    t("input.invalidDate", { format: settings.datePlaceholder }),
  );
  const [field, setField] = useState<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [today, setToday] = useState("");

  const onOpenChange = (next: boolean) => {
    if (next) setToday(localDayKey(new Date()));
    setOpen(next);
  };

  return (
    <span ref={setField} className="relative inline-flex">
      <Input
        unstyled
        {...input}
        placeholder={settings.datePlaceholder}
        maxLength={settings.dateFormat.replace(/\bD\b/, "DD").replace(/\bM\b/, "MM").length}
        required={required}
        data-autofocus={autoFocus ? "" : undefined}
        onKeyDown={(e) => {
          if (e.altKey && e.key === "ArrowDown") {
            e.preventDefault();
            onOpenChange(true);
          }
        }}
        aria-label={props["aria-label"]}
        className={`${className} w-32 pe-8 tabular-nums ${open ? "ring-2 ring-pine/30" : ""}`}
      />
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger tabIndex={-1} aria-label={t("input.openCalendar")} title={t("input.openCalendar")} className={trigger}>
          <CalendarDays aria-hidden className="size-4" />
        </PopoverTrigger>
        <DateCalendar
          anchor={field}
          finalFocus={() => ref.current}
          value={parsed ?? ""}
          max={max}
          today={today}
          canClear={!required && text !== ""}
          onPick={(iso) => {
            setText(iso ? f.isoDate(iso) : "");
            setOpen(false);
          }}
        />
      </Popover>
      {name && <input type="hidden" name={name} value={parsed ?? ""} />}
    </span>
  );
}

export function TimeInput(
  props: FieldProps & {
    /** Classes for the wrapper holding the field and its clock button (e.g. `flex-1` in a row). */
    fieldClassName?: string;
    /** Marks the field while its clock is open; pass "" when a surrounding control shows it. */
    openClassName?: string;
  },
) {
  const { name, required, className = "", fieldClassName = "", openClassName = "ring-2 ring-pine/30" } = props;
  const { t, f, settings } = useI18n();
  const { ref, input, text, setText, parsed } = useMaskedField(
    props,
    f.parseTime,
    f.clock,
    t("input.invalidTime", { format: settings.timePlaceholder }),
  );
  const [field, setField] = useState<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [nowHour, setNowHour] = useState(0);

  const onOpenChange = (next: boolean) => {
    if (next) setNowHour(zonedParts(new Date()).hour);
    setOpen(next);
  };

  return (
    <span ref={setField} className={`relative inline-flex ${fieldClassName}`}>
      <Input
        unstyled
        {...input}
        placeholder={settings.timePlaceholder}
        maxLength={f.is12h ? 12 : 5}
        required={required}
        onKeyDown={(e) => {
          if (e.altKey && e.key === "ArrowDown") {
            e.preventDefault();
            onOpenChange(true);
          }
        }}
        aria-label={props["aria-label"]}
        className={`${className} ${f.is12h ? "w-32" : "w-24"} pe-8 tabular-nums ${open ? openClassName : ""}`}
      />
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger tabIndex={-1} aria-label={t("input.openClock")} title={t("input.openClock")} className={trigger}>
          <Clock aria-hidden className="size-4" />
        </PopoverTrigger>
        <TimePicker
          anchor={field}
          finalFocus={() => ref.current}
          value={parsed ?? ""}
          nowHour={nowHour}
          canClear={!required && text !== ""}
          onPick={(hhmm, done) => {
            setText(hhmm ? f.clock(hhmm) : "");
            if (done) setOpen(false);
          }}
        />
      </Popover>
      {name && <input type="hidden" name={name} value={parsed ?? ""} />}
    </span>
  );
}

/** Date + time pair; submits "YYYY-MM-DDTHH:mm" (facility-local) under `name`. */
export function DateTimeInput({
  name,
  defaultValue = "",
  required,
  className,
  "aria-label": ariaLabel,
}: Omit<FieldProps, "value" | "onValue">) {
  const { t } = useI18n();
  const [defDate = "", defTime = ""] = defaultValue.split("T");
  const [date, setDate] = useState(defDate);
  const [time, setTime] = useState(defTime.slice(0, 5));

  return (
    <span className="inline-flex gap-1.5">
      <DateInput
        defaultValue={defDate}
        onValue={setDate}
        required={required}
        className={className}
        aria-label={ariaLabel && t("input.dateOf", { label: ariaLabel })}
      />
      <TimeInput
        defaultValue={defTime.slice(0, 5)}
        onValue={setTime}
        required={required}
        className={className}
        aria-label={ariaLabel && t("input.timeOf", { label: ariaLabel })}
      />
      {name && <input type="hidden" name={name} value={date && time ? `${date}T${time}` : ""} />}
    </span>
  );
}
