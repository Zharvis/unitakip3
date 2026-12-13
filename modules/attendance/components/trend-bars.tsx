"use client";

import { useCellTips } from "@/components/cell-tips";

/** One day of the staff Home trend: its tooltip text, and its rate with the colour of its Rate band (null: no counted Cell). */
export type TrendBar = { day: string; tip: string; percent: number | null; tone: "green" | "yellow" | "red" };

const BAR_TONES: Record<TrendBar["tone"], string> = { green: "bg-ok", yellow: "bg-warn", red: "bg-danger" };

/**
 * The trend's picture: one bar per day on a fixed 0-100% scale, coloured by Rate band; a day
 * without counted Cells has a short dashed stub. Hidden from assistive technology (the part
 * summarises it and lists every day in a table); the bars share one tooltip on hover.
 */
export function TrendBars({ bars }: { bars: readonly TrendBar[] }) {
  const { tipHandlers, tooltip } = useCellTips();
  return (
    <>
      <div aria-hidden {...tipHandlers} className="flex h-24 items-end gap-0.5 border-b border-line">
        {bars.map(({ day, tip, percent, tone }) => (
          <div key={day} data-tip={tip} className="flex h-full flex-1 items-end">
            {percent === null ? (
              <div className="h-1 w-full border-t-2 border-dashed border-line" />
            ) : (
              <div className={`w-full rounded-t-[4px] ${BAR_TONES[tone]}`} style={{ height: `${Math.max(percent, 2)}%` }} />
            )}
          </div>
        ))}
      </div>
      {tooltip}
    </>
  );
}
