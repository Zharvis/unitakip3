"use client";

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
    <div role="group" aria-label={t("plan.day")} className="grid grid-cols-7 gap-1 rounded-full bg-sunken p-1">
      {f.week.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={day === d}
          aria-label={f.weekday(d, "long")}
          onClick={() => onDay(d)}
          className="flex h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-full text-xs font-semibold text-mute aria-pressed:bg-surface aria-pressed:font-bold aria-pressed:text-ink-strong aria-pressed:shadow-[var(--shadow-card)]"
        >
          {f.weekday(d, "short")}
          <span aria-hidden className="flex h-1 gap-0.5">
            {Array.from({ length: Math.min(counts?.(d) ?? 0, 4) }, (_, i) => (
              <span key={i} className="size-1 rounded-full bg-current opacity-60" />
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}
