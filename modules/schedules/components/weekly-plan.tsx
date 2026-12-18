"use client";

// Client Component so weekday names, week start and time format follow the user's language.

import { Fragment, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import type { PlanEntry } from "@/modules/schedules/plan-entry";
import { DAY_END, STEP, fromMin, toMin } from "@/modules/schedules/plan-times";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tip } from "@/components/ui/tooltip";
import { localWeekday } from "@/lib/time";
import { DayStrip } from "@/modules/schedules/components/day-strip";

/** A plan entry placed on the grid. */
export type GridEntry = PlanEntry & {
  id: number;
  /** Set for group plan entries (needed to edit them). */
  location_id?: number;
  /** Omitted for uni plan entries: those are always at the Uni location. */
  location?: { name: string; color: string | null } | null;
};

export const hourTime = (h: number) => `${String(h).padStart(2, "0")}:00`;

type Location = { id: number; name: string; color: string | null };

/**
 * Read-only week overview, as on the student and group detail pages. Below `md` it shows one day
 * under a week strip, starting with today, as the plan editor does on a phone.
 */
export function WeekView({
  entries,
  fixedLocation,
}: {
  entries: GridEntry[];
  /** Shown on every entry that has no location of its own (uni plan entries are at Uni). */
  fixedLocation?: { name: string; color: string | null } | null;
}) {
  // The facility's weekday, the same on the server and in the browser.
  const [day, setDay] = useState(() => localWeekday(new Date()));
  return (
    <>
      <div data-view="day" className="flex flex-col gap-2 md:hidden">
        <DayStrip day={day} onDay={setDay} counts={(d) => entries.filter((e) => e.weekday === d).length} />
        <TimeGrid entries={entries} fixedLocation={fixedLocation} days={[day]} hourPx={56} header={false} />
      </div>
      <div className="max-md:hidden">
        <TimeGrid entries={entries} fixedLocation={fixedLocation} />
      </div>
    </>
  );
}

/** A draft entry drawn over the grid while it is being edited. */
export type Ghost = { weekdays: number[]; start: string; end: string; title: string; locationId: number | null };

type Props = {
  entries: GridEntry[];
  /** Location choices of the plan, to resolve an entry's `location_id`. */
  locations?: Location[];
  /** Shown on every entry that has no location of its own (uni plan entries are at Uni). */
  fixedLocation?: { name: string; color: string | null } | null;
  /** Weekday numbers to show, in order. Default: the whole week. One day gives a roomy day view. */
  days?: number[];
  hourPx?: number;
  /** Seven columns squeezed into the available width instead of scrolling sideways. */
  fit?: boolean;
  /** Weekday names above the columns (off for a single-day view that has its own day picker). */
  header?: boolean;
  /** The draft, drawn over the grid. The entry it replaces (`selectedId`) is hidden. */
  ghost?: Ghost | null;
  selectedId?: number | null;
  onEntryClick?: (e: GridEntry) => void;
  /** A click on free time: the weekday and the minute, snapped to the half hour. */
  onSlotClick?: (weekday: number, minute: number) => void;
  /** A mouse drag over free time (snapped to 15 minutes). Touch scrolls instead. */
  onRange?: (weekday: number, startMin: number, endMin: number) => void;
  /** An entry's bottom edge dragged to a new end (minutes, snapped to 15 minutes). Mouse and touch. */
  onResize?: (entry: GridEntry, endMin: number) => Promise<unknown> | void;
  /** The one entry that shows the resize grip (and a ring): the picked one. */
  resizableId?: number | null;
  /** The draft's bottom edge dragged: called while it moves. */
  onGhostResize?: (endMin: number) => void;
};

/**
 * Time grid with entries placed at their times: the whole week, or any days of it. Read-only
 * unless handlers are passed (the plan editor does that).
 */
export function TimeGrid({
  entries,
  locations,
  fixedLocation,
  days: daysProp,
  hourPx = 48,
  fit = false,
  header = true,
  ghost,
  selectedId,
  onEntryClick,
  onSlotClick,
  onRange,
  onResize,
  resizableId,
  onGhostResize,
}: Props) {
  // The entry whose bottom edge is being dragged, with the end it is dragged to.
  const [resized, setResized] = useState<{ id: number; end: number } | null>(null);
  const { f } = useI18n();
  const days = daysProp ?? f.week;
  const drag = useRef<{ weekday: number; from: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  const [range, setRange] = useState<{ weekday: number; a: number; b: number } | null>(null);

  // 07:00–22:00 by default, widened to fit any entry (or the draft) outside it.
  const spans = ghost ? [...entries, { start_time: ghost.start, end_time: ghost.end }] : entries;
  const first = Math.min(7, ...spans.map((e) => Math.floor(toMin(e.start_time) / 60)));
  const last = Math.max(22, ...spans.map((e) => Math.ceil(toMin(e.end_time) / 60)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);

  const single = days.length === 1;
  const cols = fit
    ? "grid-cols-[1.75rem_repeat(var(--days),minmax(0,1fr))] @2xl:grid-cols-[3rem_repeat(var(--days),minmax(0,1fr))]"
    : f.is12h
      ? "grid-cols-[4.5rem_repeat(var(--days),minmax(0,1fr))]"
      : "grid-cols-[3rem_repeat(var(--days),minmax(0,1fr))]";
  const style = { "--days": days.length } as React.CSSProperties;

  const colorOf = (locationId: number | null | undefined, own?: GridEntry["location"]) =>
    (own ?? locations?.find((l) => l.id === locationId) ?? fixedLocation)?.color ?? "var(--room-default)";
  const place = (start: string, end: string) => ({
    top: ((toMin(start) - first * 60) / 60) * hourPx,
    height: Math.max(18, ((toMin(end) - toMin(start)) / 60) * hourPx - 2),
  });
  const minuteAt = (column: HTMLElement, clientY: number, snap: number) => {
    const y = clientY - column.getBoundingClientRect().top;
    const m = first * 60 + (y / hourPx) * 60;
    return Math.max(first * 60, Math.min(last * 60, Math.floor(m / snap) * snap));
  };

  /** Pointer handlers for a bottom-edge grip: reports the end minute under the pointer. */
  const grip = (startMin: number, onMove: (end: number) => void, onDone?: (end: number) => void) => {
    const endAt = (e: React.PointerEvent<HTMLElement>) => {
      const column = e.currentTarget.parentElement!;
      const m = first * 60 + ((e.clientY - column.getBoundingClientRect().top) / hourPx) * 60;
      return Math.max(startMin + STEP, Math.min(DAY_END, Math.round(m / STEP) * STEP));
    };
    return {
      "data-block": true,
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) onMove(endAt(e));
      },
      onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) onDone?.(endAt(e));
      },
    };
  };
  const gripClass =
    "absolute z-20 flex h-5 -translate-y-3.5 cursor-ns-resize touch-none items-end justify-center pb-1 after:h-1 after:w-6 after:rounded-full after:bg-ink/35 hover:after:bg-ink/60";

  return (
    <ScrollArea axis="horizontal" className="@container overflow-hidden rounded-[0.75rem] border border-line">
      <div className={fit || single ? "" : "min-w-[640px]"}>
        {header && (
          <div className={`grid ${cols} border-b border-line`} style={style}>
            <div />
            {days.map((d) => (
              <Tip key={d} label={f.weekday(d, "long")} describe>
                <div className="py-2 text-center text-xs font-semibold text-mute">
                  {f.weekday(d, "short")}
                </div>
              </Tip>
            ))}
          </div>
        )}
        <div className={`grid ${cols} ${header ? "" : "pt-2"}`} style={style}>
          <div aria-hidden>
            {hours.map((h, i) => (
              <div key={h} style={{ height: hourPx }} className="pe-1.5 text-end text-[0.6875rem] text-faint @2xl:pe-2">
                {i > 0 && (hourPx >= 20 || h % 2 === 0) && (
                  <span className="relative -top-1.5">
                    {fit ? (
                      <>
                        <span className="@2xl:hidden">{f.is12h ? h % 12 || 12 : h}</span>
                        <span className="hidden @2xl:inline">{f.clock(hourTime(h))}</span>
                      </>
                    ) : (
                      f.clock(hourTime(h))
                    )}
                  </span>
                )}
              </div>
            ))}
          </div>
          {days.map((d) => {
            const dayEntries = entries.filter((e) => e.weekday === d && e.id !== selectedId);
            const dragged = range?.weekday === d ? range : null;
            return (
              <div
                key={d}
                className={`relative border-s border-line ${onRange ? "select-none" : ""}`}
                onPointerDown={
                  onRange &&
                  ((e) => {
                    if (e.pointerType !== "mouse" || e.button !== 0 || (e.target as HTMLElement).closest("[data-block]")) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = { weekday: d, from: minuteAt(e.currentTarget, e.clientY, STEP), moved: false };
                  })
                }
                onPointerMove={
                  onRange &&
                  ((e) => {
                    const g = drag.current;
                    if (!g) return;
                    const to = minuteAt(e.currentTarget, e.clientY, STEP);
                    if (to !== g.from) g.moved = true;
                    if (g.moved) setRange({ weekday: d, a: Math.min(g.from, to), b: Math.max(g.from, to) + STEP });
                  })
                }
                onPointerUp={
                  onRange &&
                  ((e) => {
                    const g = drag.current;
                    drag.current = null;
                    if (!g?.moved) return;
                    const to = minuteAt(e.currentTarget, e.clientY, STEP);
                    setRange(null);
                    justDragged.current = true;
                    setTimeout(() => (justDragged.current = false));
                    onRange(d, Math.min(g.from, to), Math.max(g.from, to) + STEP);
                  })
                }
                onPointerCancel={() => {
                  drag.current = null;
                  setRange(null);
                }}
                onClick={
                  onSlotClick &&
                  ((e) => {
                    if (justDragged.current || (e.target as HTMLElement).closest("[data-block]")) return;
                    onSlotClick(d, minuteAt(e.currentTarget, e.clientY, 30));
                  })
                }
              >
                {hours.map((h) => (
                  <div
                    key={h}
                    style={{ height: hourPx }}
                    className={`border-t border-line first:border-t-0 ${onSlotClick ? "cursor-pointer hover:bg-sunken" : ""}`}
                  />
                ))}
                {layoutDay(dayEntries).map(({ e, lane, lanes }) => {
                  const loc = e.location ?? locations?.find((l) => l.id === e.location_id) ?? fixedLocation ?? null;
                  const end = resized?.id === e.id ? fromMin(resized.end) : e.end_time;
                  const box = place(e.start_time, end);
                  const lanePos = { insetInlineStart: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` };
                  const block = {
                    "data-block": true,
                    title: `${f.clock(e.start_time)}–${f.clock(end)} ${e.title ?? loc?.name ?? ""}`,
                    style: { ...box, ...lanePos, "--c": colorOf(e.location_id, e.location) } as React.CSSProperties,
                    className: `plan-block absolute flex flex-col justify-start overflow-hidden rounded-[0.5rem] text-start leading-tight ${
                      fit ? "px-1 py-0.5 text-[10px] @2xl:px-1.5 @2xl:text-[11px]" : single ? "px-2.5 py-1.5 text-sm" : "px-1.5 py-0.5 text-[11px]"
                    } ${onEntryClick ? "cursor-pointer hover:brightness-95" : ""} ${resizableId === e.id ? "z-10 ring-2 ring-pine" : ""}`,
                  };
                  const content = (
                    <>
                      <div className="truncate font-bold">{e.title || loc?.name}</div>
                      <div className={`plan-block-meta truncate ${single ? "text-xs" : ""} ${fit ? "hidden @2xl:block" : ""}`}>
                        {f.clock(e.start_time)}–{f.clock(end)}
                      </div>
                      {e.title && !fixedLocation && loc && (
                        <div className={`plan-block-meta truncate ${fit ? "hidden @2xl:block" : ""}`}>{loc.name}</div>
                      )}
                    </>
                  );
                  return (
                    <Fragment key={e.id}>
                    {onEntryClick ? (
                      <Button {...block} onClick={() => onEntryClick(e)}>
                        {content}
                      </Button>
                    ) : (
                      <div {...block}>{content}</div>
                    )}
                    {onResize && resizableId === e.id && (
                      <div
                        aria-hidden
                        style={{ top: box.top + box.height, ...lanePos }}
                        className={gripClass}
                        {...grip(
                          toMin(e.start_time),
                          (m) => setResized({ id: e.id, end: m }),
                          async (m) => {
                            if (m !== toMin(e.end_time)) await onResize(e, m);
                            setResized(null);
                          },
                        )}
                      />
                    )}
                    </Fragment>
                  );
                })}
                {ghost?.weekdays.includes(d) && (
                  <div
                    data-block
                    aria-hidden
                    style={{ ...place(ghost.start, ghost.end), "--c": colorOf(ghost.locationId) } as React.CSSProperties}
                    className={`plan-block pointer-events-none absolute inset-x-0.5 z-10 overflow-hidden rounded-[0.5rem] leading-tight ring-2 ring-pine ${
                      fit ? "px-1 py-0.5 text-[10px] @2xl:px-1.5 @2xl:text-[11px]" : single ? "px-2.5 py-1.5 text-sm" : "px-1.5 py-0.5 text-[11px]"
                    }`}
                  >
                    {ghost.title && <div className="truncate font-bold">{ghost.title}</div>}
                    <div className={`truncate font-semibold ${single ? "text-xs" : ""}`}>
                      {f.clock(ghost.start)}–{f.clock(ghost.end)}
                    </div>
                  </div>
                )}
                {ghost?.weekdays.includes(d) && onGhostResize && (
                  <div
                    aria-hidden
                    style={{ top: place(ghost.start, ghost.end).top + place(ghost.start, ghost.end).height }}
                    className={`${gripClass} inset-x-0.5`}
                    {...grip(toMin(ghost.start), onGhostResize)}
                  />
                )}
                {dragged && (
                  <div
                    aria-hidden
                    style={place(fromMin(dragged.a), fromMin(Math.min(dragged.b, DAY_END)))}
                    className="pointer-events-none absolute inset-x-0.5 z-10 rounded-[0.5rem] bg-pine-soft px-1.5 py-0.5 text-[11px] font-semibold text-pine ring-2 ring-pine"
                  >
                    {f.clock(fromMin(dragged.a))}–{f.clock(fromMin(Math.min(dragged.b, DAY_END)))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </ScrollArea>
  );
}

/** Greedy lane assignment so overlapping entries sit side by side. */
export function layoutDay<E extends PlanEntry>(entries: E[]) {
  const sorted = entries.toSorted((a, b) => a.start_time.localeCompare(b.start_time));
  const out: { e: E; lane: number; lanes: number }[] = [];
  let cluster: { e: E; lane: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((c) => c.lane + 1));
    for (const c of cluster) out.push({ ...c, lanes });
    cluster = [];
  };
  for (const e of sorted) {
    if (toMin(e.start_time) >= clusterEnd) flush();
    const laneEnds: number[] = [];
    for (const c of cluster) laneEnds[c.lane] = Math.max(laneEnds[c.lane] ?? 0, toMin(c.e.end_time));
    let lane = laneEnds.findIndex((end) => end <= toMin(e.start_time));
    if (lane === -1) lane = laneEnds.length;
    cluster.push({ e, lane });
    clusterEnd = Math.max(clusterEnd, toMin(e.end_time));
  }
  flush();
  return out;
}
