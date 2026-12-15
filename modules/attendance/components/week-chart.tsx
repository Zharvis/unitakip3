"use client";

import { useId, useState } from "react";
import { areaPath, linePath, runs } from "../week-chart-geometry";

/** One day's rate (null: no counted Cell), with its date and rate as the hover card writes them. */
export type WeekChartValue = { percent: number | null; date: string; text: string };

/** One position of the chart: its axis label, the hover card's title, and the rates of the day in each 7 days. */
export type WeekChartDay = { key: string; label: string; title: string; current: WeekChartValue; previous: WeekChartValue };

const STEP = 100;
const HEIGHT = 100;

const point = (index: number, value: number) => ({ x: index * STEP, y: HEIGHT - value });

/** A fill that fades from the series colour at the line to nothing at the baseline. */
function Fade({ id, color, opacity }: { id: string; color: string; opacity: number }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" style={{ stopColor: color, stopOpacity: opacity }} />
      <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
    </linearGradient>
  );
}

function Series({ values, fill, faded }: { values: readonly (number | null)[]; fill: string; faded?: boolean }) {
  return runs(values)
    .filter((run) => run.length > 1)
    .map((run) => {
      const points = run.map(({ index, value }) => point(index, value));
      return (
        <g key={run[0].index}>
          <path d={areaPath(points, HEIGHT)} fill={`url(#${fill})`} stroke="none" />
          <path
            d={linePath(points)}
            fill="none"
            className="stroke-pine"
            strokeOpacity={faded ? 0.45 : 1}
            strokeWidth={faded ? 1.5 : 2}
            strokeDasharray={faded ? "5 4" : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      );
    });
}

/** Dots where a line can't show a point: a day alone between gaps, and this week's latest day. */
function dots(values: readonly (number | null)[], markLast: boolean) {
  const all = runs(values);
  const lone = all.filter((run) => run.length === 1).map((run) => run[0]);
  const last = all.at(-1)?.at(-1);
  return markLast && last && !lone.includes(last) ? [...lone, last] : lone;
}

/**
 * The last 7 days against the 7 days before, each day over the day a week earlier, as two smooth
 * areas on a fixed 0-100% scale: the last 7 days bold, the 7 before light and dashed. A day without
 * counted Cells breaks its line. Hovering a day marks it and shows both days' rates in a card.
 * Hidden from assistive technology: the part lists every day in a table.
 */
export function WeekChart({
  days,
  ticks,
  legend,
}: {
  days: readonly WeekChartDay[];
  ticks: readonly { value: number; label: string }[];
  legend: { current: string; previous: string };
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  // useId's characters are not all valid in a url(#…) reference.
  const id = useId().replace(/[^\w-]/g, "");
  const last = days.length - 1;
  const width = last * STEP;
  const current = days.map((d) => d.current.percent);
  const previous = days.map((d) => d.previous.percent);
  const at = (index: number) => (index / last) * 100;
  const left = (index: number) => `${at(index)}%`;
  const active = hovered === null ? null : days[hovered];
  const markers = [
    ...dots(previous, false).map((d) => ({ ...d, faded: true })),
    ...dots(current, true).map((d) => ({ ...d, faded: false })),
  ];
  return (
    <div className="flex flex-col gap-2">
      <div aria-hidden className="flex gap-2">
        <div className="relative h-48 w-9 shrink-0 text-right text-xs text-mute">
          {ticks.map(({ value, label }) => (
            <span key={value} className="absolute right-0 -translate-y-1/2" style={{ top: `${HEIGHT - value}%` }}>
              {label}
            </span>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="relative h-48" onPointerLeave={() => setHovered(null)}>
            <svg viewBox={`0 0 ${width} ${HEIGHT}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
              {ticks.map(({ value }) => (
                <line
                  key={value}
                  x1={0}
                  x2={width}
                  y1={HEIGHT - value}
                  y2={HEIGHT - value}
                  className="stroke-line"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              <defs>
                <Fade id={`${id}-current`} color="var(--pine)" opacity={0.35} />
                <Fade id={`${id}-previous`} color="var(--pine)" opacity={0.12} />
              </defs>
              <Series values={previous} fill={`${id}-previous`} faded />
              <Series values={current} fill={`${id}-current`} />
            </svg>
            {markers.map(({ index, value, faded }) => (
              <span
                key={`${faded}-${index}`}
                className={`absolute size-2 -translate-1/2 rounded-full ring-2 ring-surface ${faded ? "bg-[color-mix(in_oklab,var(--pine)_45%,var(--surface))]" : "bg-pine"}`}
                style={{ left: left(index), top: `${HEIGHT - value}%` }}
              />
            ))}
            {hovered !== null && active && (
              <>
                <div className="absolute inset-y-0 w-px -translate-x-1/2 bg-line-strong" style={{ left: left(hovered) }} />
                {[
                  { value: active.previous.percent, faded: true },
                  { value: active.current.percent, faded: false },
                ].map(({ value, faded }) =>
                  value === null ? null : (
                    <span
                      key={String(faded)}
                      data-hover-dot=""
                      className={`absolute size-2.5 -translate-1/2 rounded-full ring-2 ring-surface ${faded ? "bg-[color-mix(in_oklab,var(--pine)_45%,var(--surface))]" : "bg-pine"}`}
                      style={{ left: left(hovered), top: `${HEIGHT - value}%` }}
                    />
                  ),
                )}
              </>
            )}
            {days.map((d, i) => {
              const from = Math.max(0, at(i - 0.5));
              const to = Math.min(100, at(i + 0.5));
              return (
                <div
                  key={d.key}
                  data-day={d.key}
                  className="absolute inset-y-0"
                  style={{ left: `${from}%`, width: `${to - from}%` }}
                  onPointerEnter={() => setHovered(i)}
                  onPointerDown={() => setHovered(i)}
                />
              );
            })}
            {hovered !== null && active && (
              <div
                data-hover-card=""
                className={`pointer-events-none absolute top-1/2 z-10 flex min-w-40 -translate-y-1/2 flex-col gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-lift)] ${
                  hovered < days.length / 2 ? "ml-3" : "-translate-x-full -ml-3"
                }`}
                style={{ left: left(hovered) }}
              >
                <span className="font-semibold text-ink-strong">{active.title}</span>
                {[
                  { value: active.current, faded: false },
                  { value: active.previous, faded: true },
                ].map(({ value, faded }) => (
                  <span key={String(faded)} className="flex items-center gap-2">
                    <span className={`size-2.5 shrink-0 rounded-[3px] ${faded ? "bg-[color-mix(in_oklab,var(--pine)_45%,var(--surface))]" : "bg-pine"}`} />
                    <span className="flex-1 whitespace-nowrap text-mute">{value.date}</span>
                    <span className="whitespace-nowrap font-semibold text-ink tabular-nums">{value.text}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="relative h-4 text-xs text-mute">
            {days.map((d, i) => (
              <span
                key={d.key}
                className={`absolute top-0 ${i === 0 ? "" : i === last ? "-translate-x-full" : "-translate-x-1/2"}`}
                style={{ left: left(i) }}
              >
                {d.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div aria-hidden className="flex justify-center gap-4 text-xs text-ink">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded-full bg-pine" />
          {legend.current}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 border-t-[1.5px] border-dashed border-pine/45" />
          {legend.previous}
        </span>
      </div>
    </div>
  );
}
