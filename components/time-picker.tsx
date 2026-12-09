"use client";

// The clock popover behind <TimeInput>: an hour grid over a minute grid (5-minute steps), shown in
// the locale's clock (24h or 12h with its day periods). Picking an hour keeps the panel open and
// moves to the minutes; picking a minute finishes. Popover mechanics: picker-popover.tsx.

import { useEffect, useRef, useState } from "react";
import { type PickerAnchor, pickerPanel, usePickerPopover } from "@/components/picker-popover";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { zonedParts } from "@/lib/time";

const pad2 = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const COLS = 6;

type Focus = { grid: "hour" | "minute"; index: number } | null;

export function TimePicker({
  value,
  canClear,
  onPick,
  ...anchor
}: PickerAnchor & {
  /** Selected "HH:mm", or "" when empty/invalid. */
  value: string;
  canClear: boolean;
  /** Called with the picked "HH:mm", or "" to clear. */
  onPick: (hhmm: string) => void;
}) {
  const { t, f } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);
  const [hour, setHour] = useState<number | null>(null);
  const [minute, setMinute] = useState<number | null>(null);
  const [tabStop, setTabStop] = useState({ hour: 0, minute: 0 });
  const [focus, setFocus] = useState<Focus>(null);

  const { open, close, props } = usePickerPopover({
    ...anchor,
    label: t("input.clock"),
    onOpen: () => {
      const m = /^(\d{2}):(\d{2})$/.exec(value);
      const h = m ? Number(m[1]) : null;
      const min = m ? Number(m[2]) : null;
      setHour(h);
      setMinute(min);
      const startHour = h ?? zonedParts(new Date()).hour;
      const minuteIndex = min !== null && min % 5 === 0 ? min / 5 : 0;
      setTabStop({ hour: startHour, minute: minuteIndex });
      setFocus({ grid: "hour", index: startHour });
    },
  });

  useEffect(() => {
    if (!open || !focus) return;
    panelRef.current
      ?.querySelector<HTMLButtonElement>(`button[data-grid="${focus.grid}"][data-index="${focus.index}"]`)
      ?.focus({ preventScroll: true });
    // Each move sets a fresh object, so this runs once per requested focus.
  }, [open, focus]);

  const pickHour = (h: number) => {
    const min = minute ?? 0;
    setHour(h);
    setMinute(min);
    onPick(`${pad2(h)}:${pad2(min)}`);
    const index = min % 5 === 0 ? min / 5 : 0;
    setTabStop({ hour: h, minute: index });
    setFocus({ grid: "minute", index });
  };

  const pickMinute = (min: number) => {
    const h = hour ?? zonedParts(new Date()).hour;
    onPick(`${pad2(h)}:${pad2(min)}`);
    close(true);
  };

  const pickNow = () => {
    const now = zonedParts(new Date());
    onPick(`${pad2(now.hour)}:${pad2(now.minute)}`);
    close(true);
  };

  /** Hour label in the locale's clock: "08" (24h) or "8 AM" (12h). */
  const hourLabel = (h: number) => (f.is12h ? f.clock(`${pad2(h)}:00`).replace(/[:.]00/, "") : pad2(h));

  const onGridKey = (grid: "hour" | "minute", count: number, index: number) => (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl" ? -1 : 1;
    const delta =
      e.key === "ArrowRight" ? rtl : e.key === "ArrowLeft" ? -rtl : e.key === "ArrowDown" ? COLS : e.key === "ArrowUp" ? -COLS : null;
    let next: number | null = delta === null ? null : index + delta;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = count - 1;
    if (next === null || next < 0 || next >= count) return;
    e.preventDefault();
    setTabStop((s) => ({ ...s, [grid]: next }));
    setFocus({ grid, index: next });
  };

  // Circles in a 24h clock; 12h labels ("11 PM") need the full column, so pills there.
  const cell = (selected: boolean, quiet: boolean) =>
    `flex h-10 cursor-pointer items-center justify-center justify-self-center rounded-full tabular-nums transition-colors sm:h-9 ${
      f.is12h ? "w-full" : "w-10 sm:w-9"
    } ${
      selected
        ? "bg-pine font-bold text-on-pine hover:bg-pine-hover"
        : quiet
          ? "text-faint hover:bg-sunken hover:text-ink"
          : "font-medium text-ink hover:bg-sunken"
    }`;

  return (
    <div {...props} className={`${pickerPanel} w-[18.5rem] sm:w-[17rem]`}>
      {open && (
        <div ref={panelRef}>
          <div role="group" aria-label={t("input.hour")}>
            <div aria-hidden className="mb-1 ps-1.5 text-xs font-bold text-mute">
              {t("input.hour")}
            </div>
            <div className="grid grid-cols-6 gap-y-0.5">
              {HOURS.map((h) => (
                <button
                  key={h}
                  type="button"
                  data-grid="hour"
                  data-index={h}
                  tabIndex={h === tabStop.hour ? 0 : -1}
                  aria-pressed={h === hour}
                  aria-label={f.clock(`${pad2(h)}:00`)}
                  onClick={() => pickHour(h)}
                  onKeyDown={onGridKey("hour", HOURS.length, h)}
                  // Night hours stay quieter: the house runs mostly 06:00–23:00.
                  className={`${cell(h === hour, h < 6)} ${f.is12h ? "text-xs" : "text-sm"}`}
                >
                  {hourLabel(h)}
                </button>
              ))}
            </div>
          </div>

          <div role="group" aria-label={t("input.minute")} className="mt-3">
            <div aria-hidden className="mb-1 ps-1.5 text-xs font-bold text-mute">
              {t("input.minute")}
            </div>
            <div className="grid grid-cols-6 gap-y-0.5">
              {MINUTES.map((m, i) => (
                <button
                  key={m}
                  type="button"
                  data-grid="minute"
                  data-index={i}
                  tabIndex={i === tabStop.minute ? 0 : -1}
                  aria-pressed={m === minute}
                  aria-label={hour !== null ? f.clock(`${pad2(hour)}:${pad2(m)}`) : `:${pad2(m)}`}
                  onClick={() => pickMinute(m)}
                  onKeyDown={onGridKey("minute", MINUTES.length, i)}
                  className={`${cell(m === minute, false)} text-sm`}
                >
                  {pad2(m)}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
            <button type="button" onClick={pickNow} className={`${btn.ghost} !px-2.5 !py-1 text-pine-link hover:text-pine`}>
              {t("input.now")}
            </button>
            {canClear && (
              <button type="button" onClick={() => {
                  onPick("");
                  close(true);
                }} className={`${btn.ghost} !px-2.5 !py-1`}>
                {t("input.clear")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
