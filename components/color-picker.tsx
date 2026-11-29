"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { CHANNEL_B_SWATCHES } from "@/lib/color-swatches";
import { useI18n } from "@/lib/i18n/client";

function normalizeHex(hex: string) {
  return hex.trim().toLowerCase();
}

/**
 * Curated OKLCH Channel B colour picker with a custom native fallback.
 * Submits a standard `#rrggbb` hidden input and resets with its enclosing `<form>`.
 */
export function ColorPicker({
  name = "color",
  defaultValue,
  ariaLabel,
  className = "",
}: {
  name?: string;
  defaultValue: string;
  ariaLabel?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const initial = normalizeHex(defaultValue);
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const customRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const onReset = () => {
      setValue(initial);
      setOpen(false);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [initial]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const labelText = ariaLabel ?? t("common.colour");

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <input ref={inputRef} type="hidden" name={name} value={value} />
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={labelText}
        title={labelText}
        onClick={(e) => {
          e.preventDefault();
          setOpen((v) => !v);
        }}
        className="inline-flex h-9 w-14 cursor-pointer items-center justify-center gap-1.5 rounded-[0.75rem] bg-surface px-2 text-mute shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-lift)]"
      >
        <span
          aria-hidden
          className="dot size-4 shrink-0 rounded-full"
          style={{ "--c": value } as React.CSSProperties}
        />
        <ChevronDown aria-hidden className="size-3.5 shrink-0" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={labelText}
          className="absolute start-0 top-full z-40 mt-1.5 w-48 rounded-[1rem] bg-surface p-2.5 shadow-[var(--shadow-lift)]"
        >
          <div className="grid grid-cols-4 gap-2">
            {CHANNEL_B_SWATCHES.map((swatch) => {
              const selected = value === swatch.hex;
              const swatchLabel = t(`common.swatches.${swatch.id}`);
              const bright = "bright" in swatch && swatch.bright;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  title={swatchLabel}
                  aria-label={swatchLabel}
                  aria-pressed={selected}
                  onClick={(e) => {
                    e.preventDefault();
                    setValue(swatch.hex);
                    setOpen(false);
                  }}
                  className={`dot relative mx-auto grid size-7 cursor-pointer place-items-center rounded-full transition-transform hover:scale-110 ${
                    bright ? "text-[var(--n-900)]" : "text-on-pine"
                  } ${
                    selected ? "ring-2 ring-ink-strong ring-offset-2 ring-offset-surface" : ""
                  }`}
                  style={{ "--c": swatch.hex } as React.CSSProperties}
                >
                  {selected && <Check aria-hidden className="size-3.5 stroke-[2.75]" />}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                customRef.current?.click();
              }}
              className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-start text-xs font-semibold text-mute transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <span
                aria-hidden
                className="dot size-3.5 shrink-0 rounded-full"
                style={{ "--c": value } as React.CSSProperties}
              />
              <span className="truncate">{t("common.customColour")}</span>
            </button>
            <input
              ref={customRef}
              type="color"
              value={value}
              aria-label={t("common.customColour")}
              onChange={(e) => setValue(normalizeHex(e.target.value))}
              className="size-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
            />
          </div>
        </div>
      )}
    </div>
  );
}
