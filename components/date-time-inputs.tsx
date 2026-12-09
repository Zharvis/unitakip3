"use client";

// Date/time inputs in the app's language. Native <input type="date|time|datetime-local">
// render in the *browser's* locale, so these show the formats configured in
// locales/<code>/locale.json instead (e.g. DD.MM.YYYY, 24h HH:mm or MM/DD/YYYY, 12h) while
// submitting the same ISO-style values ("YYYY-MM-DD", "HH:mm", "YYYY-MM-DDTHH:mm") under
// `name` via a hidden input.

import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, Clock } from "lucide-react";
import { DateCalendar } from "@/components/date-calendar";
import { TimePicker } from "@/components/time-picker";
import { useI18n } from "@/lib/i18n/client";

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

  // <form>.reset() doesn't touch React state, so restore the default ourselves (unless the reset
  // was cancelled, as ActionForm does after a failed submit).
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onReset = (e: Event) => {
      if (!e.defaultPrevented) setText(format(defaultValue));
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [defaultValue, format]);

  /** Tidy up lenient input ("1.2.2026", "830") once the user leaves the field. */
  const onBlur = () => {
    if (parsed) setText(format(parsed));
  };

  return { ref, text, setText, parsed, onBlur };
}

export function DateInput(props: FieldProps) {
  const { name, required, max, autoFocus, className = "" } = props;
  const { t, f, settings } = useI18n();
  const { ref, text, setText, parsed, onBlur } = useMaskedField(
    props,
    f.parseDate,
    f.isoDate,
    t("input.invalidDate", { format: settings.datePlaceholder }),
  );
  const fieldRef = useRef<HTMLSpanElement>(null);
  const popoverId = useId();
  const anchorName = `--date-${popoverId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [open, setOpen] = useState(false);

  const openCalendar = () => {
    try {
      document.getElementById(popoverId)?.showPopover();
    } catch {
      // Already open, or popovers unsupported: typing still works.
    }
  };

  return (
    <span ref={fieldRef} className="relative inline-flex" style={{ anchorName } as React.CSSProperties}>
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={settings.datePlaceholder}
        maxLength={settings.dateFormat.replace(/\bD\b/, "DD").replace(/\bM\b/, "MM").length}
        required={required}
        data-autofocus={autoFocus ? "" : undefined}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.altKey && e.key === "ArrowDown") {
            e.preventDefault();
            openCalendar();
          }
        }}
        aria-label={props["aria-label"]}
        className={`${className} w-32 pe-8 tabular-nums ${open ? "ring-2 ring-pine/30" : ""}`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("input.openCalendar")}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t("input.openCalendar")}
        popoverTarget={popoverId}
        popoverTargetAction="toggle"
        className={`absolute inset-y-0 end-0 flex cursor-pointer items-center px-2 transition-colors hover:text-ink ${open ? "text-pine" : "text-faint"}`}
      >
        <CalendarDays aria-hidden className="size-4" />
      </button>
      <DateCalendar
        id={popoverId}
        anchorName={anchorName}
        anchorRef={fieldRef}
        value={parsed ?? ""}
        max={max}
        canClear={!required && text !== ""}
        onPick={(iso) => setText(iso ? f.isoDate(iso) : "")}
        onDone={() => ref.current?.focus({ preventScroll: true })}
        onOpenChange={setOpen}
      />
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
  const { ref, text, setText, parsed, onBlur } = useMaskedField(
    props,
    f.parseTime,
    f.clock,
    t("input.invalidTime", { format: settings.timePlaceholder }),
  );
  const fieldRef = useRef<HTMLSpanElement>(null);
  const popoverId = useId();
  const anchorName = `--time-${popoverId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [open, setOpen] = useState(false);

  return (
    <span ref={fieldRef} className={`relative inline-flex ${fieldClassName}`} style={{ anchorName } as React.CSSProperties}>
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={settings.timePlaceholder}
        maxLength={f.is12h ? 12 : 5}
        required={required}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.altKey && e.key === "ArrowDown") {
            e.preventDefault();
            try {
              document.getElementById(popoverId)?.showPopover();
            } catch {
              // Already open, or popovers unsupported: typing still works.
            }
          }
        }}
        aria-label={props["aria-label"]}
        className={`${className} ${f.is12h ? "w-32" : "w-24"} pe-8 tabular-nums ${open ? openClassName : ""}`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("input.openClock")}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t("input.openClock")}
        popoverTarget={popoverId}
        popoverTargetAction="toggle"
        className={`absolute inset-y-0 end-0 flex cursor-pointer items-center px-2 transition-colors hover:text-ink ${open ? "text-pine" : "text-faint"}`}
      >
        <Clock aria-hidden className="size-4" />
      </button>
      <TimePicker
        id={popoverId}
        anchorName={anchorName}
        anchorRef={fieldRef}
        value={parsed ?? ""}
        canClear={!required && text !== ""}
        onPick={(hhmm) => setText(hhmm ? f.clock(hhmm) : "")}
        onDone={() => ref.current?.focus({ preventScroll: true })}
        onOpenChange={setOpen}
      />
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
