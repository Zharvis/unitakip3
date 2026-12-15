"use client";

import { useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioRow, createRadioGroupController } from "@/components/ui/radio";
import { Tip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n/client";
import { dialValue, type DialFace } from "@/lib/clock-dial";

const pad = (n: number) => String(n).padStart(2, "0");
const OUTER_HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const INNER_HOURS = [0, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
const MINUTES = Array.from({ length: 60 }, (_, m) => m);

// Each mark is turned to its place on the ring and turned back upright.
const mark =
  "absolute start-1/2 top-1/2 -ms-4 -mt-4 flex size-8 items-center justify-center rounded-full tabular-nums [transform:rotate(calc(var(--turn)*1turn))_translateY(calc(var(--ring)*-1))_rotate(calc(var(--turn)*-1turn))] hover:bg-surface data-checked:bg-pine data-checked:text-on-pine";

function Mark({ value, turn, ring, label, minor }: { value: number; turn: number; ring: string; label: string; minor?: "small" | "dot" }) {
  return (
    <RadioRow
      value={String(value)}
      aria-label={label}
      style={{ "--turn": turn, "--ring": ring } as React.CSSProperties}
      className={`${mark} ${
        minor === "small"
          ? "z-[1] text-xs text-mute"
          : minor === "dot"
            ? "group z-0 !size-3 !-ms-1.5 !-mt-1.5 text-xs text-mute data-checked:z-10 data-checked:!size-8 data-checked:!-ms-4 data-checked:!-mt-4"
            : "z-[1] text-sm text-ink"
      }`}
    >
      {minor === "dot" ? (
        <>
          <span aria-hidden className="size-1 rounded-full bg-line-strong group-data-checked:hidden" />
          <span aria-hidden className="hidden text-xs group-data-checked:inline">{label}</span>
        </>
      ) : (
        label
      )}
    </RadioRow>
  );
}

/** A round dial beside a time field: pick the hour, then the minute. Hands the time to `onPick` as "HH:mm". */
export function ClockPicker({
  getValue,
  onPick,
  className = "",
}: {
  getValue: () => string | null;
  onPick: (time: string) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<DialFace>("hour");
  const [hour, setHour] = useState<number | null>(null);
  const [minute, setMinute] = useState(0);
  const [hours] = useState(() => createRadioGroupController());
  const [minutes] = useState(() => createRadioGroupController());
  const drag = useRef<{ x: number; y: number; moved: boolean; onMark: boolean } | null>(null);

  // Focus sits on the face's checked number, on opening and on each step.
  useEffect(() => {
    if (open) (step === "hour" ? hours : minutes).focus();
  }, [open, step, hours, minutes]);

  const openChange = (next: boolean) => {
    if (next) {
      const [h, m] = (getValue() ?? "").split(":");
      setHour(h ? Number(h) : null);
      setMinute(m ? Number(m) : 0);
      setStep("hour");
    }
    setOpen(next);
  };

  const pick = (value: number) => {
    if (step === "hour") {
      setHour(value);
      setStep("minute");
      return;
    }
    setMinute(value);
    onPick(`${pad(hour ?? 0)}:${pad(value)}`);
    setOpen(false);
  };

  // Enter on a radio would submit the field's form; on the dial it picks.
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const current = step === "hour" ? hour : minute;
    if (current !== null) pick(current);
  };

  const fromPoint = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const radius = box.width / 2;
    return dialValue(step, e.clientX - box.left - radius, e.clientY - box.top - radius, radius);
  };

  // A tap on a number is the radio's own click; a drag, or a tap between numbers, picks by position.
  const pointer = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      const onMark = (e.target as HTMLElement).closest('[role="radio"]') !== null;
      drag.current = { x: e.clientX, y: e.clientY, moved: false, onMark };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
        d.moved = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      const value = fromPoint(e);
      if (step === "hour") setHour(value);
      else setMinute(value);
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const d = drag.current;
      drag.current = null;
      if (d && (d.moved || !d.onMark)) pick(fromPoint(e));
    },
    onPointerCancel: () => {
      drag.current = null;
    },
  };

  const face = "relative mx-auto size-60 touch-none select-none rounded-full bg-sunken";
  const half = "!px-1.5 !py-0.5 text-3xl font-bold tabular-nums text-mute data-[active]:text-pine";

  return (
    <Popover open={open} onOpenChange={openChange}>
      <Tip label={t("input.openClock")}>
        <PopoverTrigger
          aria-label={t("input.openClock")}
          className={`${className} flex cursor-pointer items-center px-1.5 text-faint transition-colors hover:text-ink data-open:text-pine [&_svg]:size-4`}
        >
          <Clock aria-hidden />
        </PopoverTrigger>
      </Tip>
      <PopoverContent aria-label={t("input.clock")} initialFocus="none" className="w-[17.5rem]">
        <div className="mb-3 flex items-center justify-center">
          <Button
            variant="ghost"
            aria-label={t("input.hour")}
            data-active={step === "hour" ? "" : undefined}
            onClick={() => setStep("hour")}
            className={half}
          >
            {hour === null ? "--" : pad(hour)}
          </Button>
          <span aria-hidden className="text-3xl font-bold text-faint">:</span>
          <Button
            variant="ghost"
            aria-label={t("input.minute")}
            data-active={step === "minute" ? "" : undefined}
            disabled={hour === null}
            onClick={() => setStep("minute")}
            className={half}
          >
            {pad(minute)}
          </Button>
        </div>
        {step === "hour" ? (
          <RadioGroup
            aria-label={t("input.hour")}
            controller={hours}
            value={hour === null ? null : String(hour)}
            onValueChange={(v, details) => {
              if (v === null) return;
              if (details.reason === "item-press") pick(Number(v));
              else setHour(Number(v));
            }}
            onKeyDownCapture={onEnter}
            {...pointer}
            className={face}
          >
            {OUTER_HOURS.map((h, i) => (
              <Mark key={h} value={h} turn={i / 12} ring="6.25rem" label={String(h)} />
            ))}
            {INNER_HOURS.map((h, i) => (
              <Mark key={h} value={h} turn={i / 12} ring="4rem" label={pad(h)} minor="small" />
            ))}
          </RadioGroup>
        ) : (
          <RadioGroup
            aria-label={t("input.minute")}
            controller={minutes}
            value={String(minute)}
            onValueChange={(v, details) => {
              if (v === null) return;
              if (details.reason === "item-press") pick(Number(v));
              else setMinute(Number(v));
            }}
            onKeyDownCapture={onEnter}
            {...pointer}
            className={face}
          >
            {MINUTES.map((m) => (
              <Mark key={m} value={m} turn={m / 60} ring="6.25rem" label={pad(m)} minor={m % 5 === 0 ? undefined : "dot"} />
            ))}
          </RadioGroup>
        )}
      </PopoverContent>
    </Popover>
  );
}
