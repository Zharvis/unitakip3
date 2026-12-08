"use client";

// Date/time inputs in the app's language. Native <input type="date|time|datetime-local">
// render in the *browser's* locale, so these show the formats configured in
// locales/<code>/locale.json instead (e.g. DD.MM.YYYY, 24h HH:mm or MM/DD/YYYY, 12h) while
// submitting the same ISO-style values ("YYYY-MM-DD", "HH:mm", "YYYY-MM-DDTHH:mm") under
// `name` via a hidden input.

import { useEffect, useRef, useState } from "react";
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
  const picker = useRef<HTMLInputElement>(null);

  return (
    <span className="relative inline-flex">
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
        aria-label={props["aria-label"]}
        className={`${className} w-32 pe-8 tabular-nums`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("input.openCalendar")}
        onClick={() => {
          try {
            picker.current?.showPicker();
          } catch {
            // showPicker unsupported: typing still works.
          }
        }}
        className="absolute inset-y-0 end-0 flex cursor-pointer items-center px-2 text-faint hover:text-ink"
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="size-4" aria-hidden>
          <path
            fillRule="evenodd"
            d="M5.75 2a.75.75 0 0 1 .75.75V4h7V2.75a.75.75 0 0 1 1.5 0V4h.25A2.75 2.75 0 0 1 18 6.75v8.5A2.75 2.75 0 0 1 15.25 18H4.75A2.75 2.75 0 0 1 2 15.25v-8.5A2.75 2.75 0 0 1 4.75 4H5V2.75A.75.75 0 0 1 5.75 2Zm-1 5.5c-.69 0-1.25.56-1.25 1.25v6.5c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25v-6.5c0-.69-.56-1.25-1.25-1.25H4.75Z"
            clipRule="evenodd"
          />
        </svg>
      </button>
      {/* Hidden native input, only used to show the browser's calendar popup. */}
      <input
        ref={picker}
        type="date"
        max={max}
        tabIndex={-1}
        aria-hidden
        value={parsed ?? ""}
        onChange={(e) => e.target.value && setText(f.isoDate(e.target.value))}
        className="pointer-events-none absolute bottom-0 start-0 size-px opacity-0"
      />
      {name && <input type="hidden" name={name} value={parsed ?? ""} />}
    </span>
  );
}

export function TimeInput(props: FieldProps) {
  const { name, required, className = "" } = props;
  const { t, f, settings } = useI18n();
  const { ref, text, setText, parsed, onBlur } = useMaskedField(
    props,
    f.parseTime,
    f.clock,
    t("input.invalidTime", { format: settings.timePlaceholder }),
  );

  return (
    <>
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
        aria-label={props["aria-label"]}
        className={`${className} ${f.is12h ? "w-28" : "w-20"} tabular-nums`}
      />
      {name && <input type="hidden" name={name} value={parsed ?? ""} />}
    </>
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
