"use client";

import { Toggle, ToggleGroup } from "@/components/ui/toggle";
import { useI18n } from "@/lib/i18n/client";

/**
 * The week as seven buttons, one day chosen: the day picker above a one-day TimeGrid on a phone.
 * `counts` puts up to four dots under a day, one per entry.
 */
export function DayStrip({
  day,
  onDay,
  counts,
}: {
  day: number;
  onDay: (weekday: number) => void;
  counts?: (weekday: number) => number;
}) {
  const { t, f } = useI18n();
  return (
    <ToggleGroup
      aria-label={t("plan.day")}
      deselectable={false}
      value={[String(day)]}
      onValueChange={([picked]) => {
        if (picked) onDay(Number(picked));
      }}
      className="grid grid-cols-7 gap-1 rounded-full bg-sunken p-1"
    >
      {f.week.map((d) => (
        <Toggle
          key={d}
          value={String(d)}
          aria-label={f.weekday(d, "long")}
          className="flex h-11 flex-col items-center justify-center gap-1 rounded-full text-xs font-semibold text-mute data-pressed:bg-surface data-pressed:font-bold data-pressed:text-ink-strong data-pressed:shadow-[var(--shadow-card)]"
        >
          {f.weekday(d, "short")}
          <span aria-hidden className="flex h-1 gap-0.5">
            {Array.from({ length: Math.min(counts?.(d) ?? 0, 4) }, (_, i) => (
              <span key={i} className="size-1 rounded-full bg-current opacity-60" />
            ))}
          </span>
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
