"use client";

// Locale-independent date/time inputs. Native <input type="date|time|datetime-local">
// render in the browser's locale (e.g. MM/DD/YYYY, 12h clock), so these show
// DD.MM.YYYY and 24h HH:mm everywhere while submitting the same ISO-style values
// ("YYYY-MM-DD", "HH:mm", "YYYY-MM-DDTHH:mm") under `name` via a hidden input.

import { useEffect, useRef, useState } from "react";
import { displayToIsoDate, isoDateToDisplay, normalizeTime } from "@/lib/time";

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

  // <form>.reset() doesn't touch React state, so restore the default ourselves.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onReset = () => setText(format(defaultValue));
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
  const { name, required, className = "" } = props;
  const { ref, text, setText, parsed, onBlur } = useMaskedField(props, displayToIsoDate, isoDateToDisplay, "Enter a date as DD.MM.YYYY.");
  const picker = useRef<HTMLInputElement>(null);

  return (
    <span className="relative inline-flex">
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD.MM.YYYY"
        maxLength={10}
        required={required}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={onBlur}
        aria-label={props["aria-label"]}
        className={`${className} w-32 pr-8 tabular-nums`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Open calendar"
        onClick={() => {
          try {
            picker.current?.showPicker();
          } catch {
            // showPicker unsupported: typing still works.
          }
        }}
        className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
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
        tabIndex={-1}
        aria-hidden
        value={parsed ?? ""}
        onChange={(e) => e.target.value && setText(isoDateToDisplay(e.target.value))}
        className="pointer-events-none absolute bottom-0 left-0 size-px opacity-0"
      />
      {name && <input type="hidden" name={name} value={parsed ?? ""} />}
    </span>
  );
}

const identity = (s: string) => s;

export function TimeInput(props: FieldProps) {
  const { name, required, className = "" } = props;
  const { ref, text, setText, parsed, onBlur } = useMaskedField(props, normalizeTime, identity, "Enter a time as HH:mm (24h).");

  return (
    <>
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="HH:mm"
        maxLength={5}
        required={required}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={onBlur}
        aria-label={props["aria-label"]}
        className={`${className} w-20 tabular-nums`}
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
        aria-label={ariaLabel && `${ariaLabel} date`}
      />
      <TimeInput
        defaultValue={defTime.slice(0, 5)}
        onValue={setTime}
        required={required}
        className={className}
        aria-label={ariaLabel && `${ariaLabel} time`}
      />
      {name && <input type="hidden" name={name} value={date && time ? `${date}T${time}` : ""} />}
    </span>
  );
}
