"use client";

// The clock popover behind <TimeInput>: an hour grid over a minute grid (5-minute steps), shown in
// the locale's clock (24h or 12h with its day periods). Picking an hour keeps the panel open and
// moves to the minutes; picking a minute finishes. The popover is ui-sdk's; the grids are
// components/ui/choice-grid.tsx.

import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceGrid, ChoiceGridCell } from "@/components/ui/choice-grid";
import { PopoverContent } from "@/components/ui/popover";
import { useI18n } from "@/lib/i18n/client";
import { zonedParts } from "@/lib/time";

const pad2 = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, h) => pad2(h));
const MINUTES = Array.from({ length: 12 }, (_, i) => pad2(i * 5));
const TAB_STOP = '[data-slot="choice-grid-cell"][tabindex="0"]';

type Props = {
  /** Selected "HH:mm", or "" when empty/invalid. */
  value: string;
  /** The facility's hour as the popover opens: where the hour grid starts without a value. */
  nowHour: number;
  canClear: boolean;
  /** Called with the picked "HH:mm", or "" to clear. `done` says the pick is finished. */
  onPick: (hhmm: string, done: boolean) => void;
};

/** Goes inside the field's `Popover`. `anchor` is the field it hangs from, `finalFocus` where focus returns. */
export function TimePicker({
  anchor,
  finalFocus,
  ...props
}: Props & Pick<React.ComponentProps<typeof PopoverContent>, "anchor" | "finalFocus">) {
  const { t } = useI18n();
  return (
    <PopoverContent
      aria-label={t("input.clock")}
      anchor={anchor}
      finalFocus={finalFocus}
      initialFocus={`[data-clock="hour"] ${TAB_STOP}`}
      className="p-0"
    >
      <ClockPanel {...props} />
    </PopoverContent>
  );
}

function ClockPanel({ value, nowHour, canClear, onPick }: Props) {
  const { t, f } = useI18n();
  const minutesRef = useRef<HTMLDivElement>(null);
  const [hour = null, minute = null] = /^\d{2}:\d{2}$/.test(value) ? value.split(":") : [];

  const pickHour = (h: string) => {
    onPick(`${h}:${minute ?? "00"}`, false);
    minutesRef.current?.querySelector<HTMLElement>(TAB_STOP)?.focus({ preventScroll: true });
  };

  const pickNow = () => {
    const now = zonedParts(new Date());
    onPick(`${pad2(now.hour)}:${pad2(now.minute)}`, true);
  };

  // Hour label in the locale's clock: "08" (24h) or "8 AM" (12h).
  const hourLabel = (h: string) => (f.is12h ? f.clock(`${h}:00`).replace(/[:.]00/, "") : h);

  // Circles in a 24h clock; 12h labels ("11 PM") need the full column, so pills there.
  const cell = `flex h-10 items-center justify-center justify-self-center rounded-full tabular-nums transition-colors hover:bg-sunken data-selected:bg-pine data-selected:font-bold data-selected:text-on-pine data-selected:hover:bg-pine-hover data-selected:hover:text-on-pine sm:h-9 ${
    f.is12h ? "w-full" : "w-10 sm:w-9"
  }`;
  const heading = "mb-1 ps-1.5 text-xs font-bold text-mute";

  return (
    <div
      className="w-[18.5rem] p-3 sm:w-[17rem]"
      // Inside a <label>, a click on the panel's empty space would otherwise focus the field.
      onClick={(e) => {
        if (!(e.target as Element).closest("button")) e.preventDefault();
      }}
    >
      <div aria-hidden className={heading}>
        {t("input.hour")}
      </div>
      <ChoiceGrid
        data-clock="hour"
        aria-label={t("input.hour")}
        values={HOURS}
        columns={6}
        selected={hour}
        preferred={pad2(nowHour)}
        onChoose={pickHour}
        rowClassName="mb-0.5 grid grid-cols-6"
      >
        {(c) => (
          <ChoiceGridCell
            {...c}
            aria-label={f.clock(`${c.value}:00`)}
            // Night hours stay quieter: the house runs mostly 06:00–23:00.
            className={`${cell} ${f.is12h ? "text-xs" : "text-sm"} ${
              Number(c.value) < 6 ? "text-faint hover:text-ink" : "font-medium text-ink"
            }`}
          >
            {hourLabel(c.value)}
          </ChoiceGridCell>
        )}
      </ChoiceGrid>

      <div aria-hidden className={`mt-3 ${heading}`}>
        {t("input.minute")}
      </div>
      <ChoiceGrid
        ref={minutesRef}
        aria-label={t("input.minute")}
        values={MINUTES}
        columns={6}
        selected={minute}
        preferred="00"
        onChoose={(m) => onPick(`${hour ?? pad2(zonedParts(new Date()).hour)}:${m}`, true)}
        rowClassName="mb-0.5 grid grid-cols-6"
      >
        {(c) => (
          <ChoiceGridCell
            {...c}
            aria-label={hour !== null ? f.clock(`${hour}:${c.value}`) : `:${c.value}`}
            className={`${cell} text-sm font-medium text-ink`}
          >
            {c.value}
          </ChoiceGridCell>
        )}
      </ChoiceGrid>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
        <Button variant="ghost" onClick={pickNow} className="!px-2.5 !py-1 text-pine-link hover:text-pine">
          {t("input.now")}
        </Button>
        {canClear && (
          <Button variant="ghost" onClick={() => onPick("", true)} className="!px-2.5 !py-1">
            {t("input.clear")}
          </Button>
        )}
      </div>
    </div>
  );
}
