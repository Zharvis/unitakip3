"use client";

// Client Component so weekday names, week start and time format follow the user's language.

import { useI18n } from "@/lib/i18n/client";

export type PlanEntry = {
  id: number;
  weekday: number;
  start_time: string;
  end_time: string;
  title: string | null;
  /** Set for group plan entries (needed to edit them). */
  location_id?: number;
  /** Omitted for uni plan entries: those are always at the Uni location. */
  location?: { name: string; color: string | null } | null;
};

const HOUR_PX = 48;

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const hourTime = (h: number) => `${String(h).padStart(2, "0")}:00`;

type Location = { id: number; name: string; color: string | null };

/** Read-only week overview, as on the student and group detail pages. */
export function WeekView({
  entries,
  fixedLocation,
}: {
  entries: PlanEntry[];
  /** Shown on every entry that has no location of its own (uni plan entries are at Uni). */
  fixedLocation?: { name: string; color: string | null } | null;
}) {
  return <TimeGrid entries={entries} fixedLocation={fixedLocation} />;
}

/**
 * Mon–Sun time grid with entries placed at their times. Read-only unless the click handlers are
 * passed (the plan editor does that).
 */
export function TimeGrid({
  entries,
  locations,
  fixedLocation,
  selectedId,
  onEntryClick,
  onSlotClick,
}: {
  entries: PlanEntry[];
  locations?: Location[];
  fixedLocation?: { name: string; color: string | null } | null;
  selectedId?: number | null;
  onEntryClick?: (e: PlanEntry) => void;
  onSlotClick?: (weekday: number, hour: number) => void;
}) {
  const { f } = useI18n();
  // 07:00–22:00 by default, widened to fit any entry outside it.
  const first = Math.min(7, ...entries.map((e) => Math.floor(toMin(e.start_time) / 60)));
  const last = Math.max(22, ...entries.map((e) => Math.ceil(toMin(e.end_time) / 60)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);

  // The hour column needs more room for 12h labels ("10:00 PM").
  const cols = f.is12h ? "grid-cols-[4.5rem_repeat(7,1fr)]" : "grid-cols-[3rem_repeat(7,1fr)]";

  const locationOf = (e: PlanEntry) =>
    e.location ?? locations?.find((l) => l.id === e.location_id) ?? fixedLocation ?? null;

  return (
    <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800">
      <div className="min-w-[640px]">
        <div className={`grid ${cols} border-b border-slate-200 dark:border-slate-800`}>
          <div />
          {f.week.map((d) => (
            <div key={d} title={f.weekday(d, "long")} className="py-2 text-center text-xs font-semibold text-slate-500">
              {f.weekday(d, "short")}
            </div>
          ))}
        </div>
        <div className={`grid ${cols}`}>
          <div>
            {hours.map((h, i) => (
              <div key={h} style={{ height: HOUR_PX }} className="pe-2 text-end font-mono text-[10px] text-slate-400">
                {i > 0 && <span className="relative -top-1.5">{f.clock(hourTime(h))}</span>}
              </div>
            ))}
          </div>
          {f.week.map((d) => (
            <div key={d} className="relative border-s border-slate-200 dark:border-slate-800">
              {hours.map((h) => (
                <div
                  key={h}
                  style={{ height: HOUR_PX }}
                  onClick={onSlotClick && (() => onSlotClick(d, h))}
                  className={`border-t border-slate-100 first:border-t-0 dark:border-slate-800/60 ${
                    onSlotClick ? "cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40" : ""
                  }`}
                />
              ))}
              {layoutDay(entries.filter((e) => e.weekday === d)).map(({ e, lane, lanes }) => {
                const loc = locationOf(e);
                const color = loc?.color ?? "#94a3b8";
                const top = ((toMin(e.start_time) - first * 60) / 60) * HOUR_PX;
                const height = Math.max(18, ((toMin(e.end_time) - toMin(e.start_time)) / 60) * HOUR_PX - 2);
                const Block = onEntryClick ? "button" : "div";
                return (
                  <Block
                    key={e.id}
                    {...(onEntryClick && { type: "button" as const, onClick: () => onEntryClick(e) })}
                    title={`${f.clock(e.start_time)}–${f.clock(e.end_time)} ${e.title ?? loc?.name ?? ""}`}
                    style={{
                      top,
                      height,
                      insetInlineStart: `calc(${(lane / lanes) * 100}% + 2px)`,
                      width: `calc(${100 / lanes}% - 4px)`,
                      backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
                      borderInlineStartColor: color,
                    }}
                    className={`absolute overflow-hidden rounded border-s-4 px-1.5 py-0.5 text-start text-[11px] leading-tight ${
                      onEntryClick ? "cursor-pointer hover:brightness-95" : ""
                    } ${
                      selectedId === e.id ? "ring-2 ring-slate-900 dark:ring-slate-100" : ""
                    }`}
                  >
                    <div className="truncate font-semibold">{e.title || loc?.name}</div>
                    <div className="truncate font-mono text-slate-600 dark:text-slate-400">
                      {f.clock(e.start_time)}–{f.clock(e.end_time)}
                    </div>
                    {e.title && !fixedLocation && loc && (
                      <div className="truncate text-slate-600 dark:text-slate-400">{loc.name}</div>
                    )}
                  </Block>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Greedy lane assignment so overlapping entries sit side by side. */
function layoutDay(entries: PlanEntry[]) {
  const sorted = [...entries].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const out: { e: PlanEntry; lane: number; lanes: number }[] = [];
  let cluster: { e: PlanEntry; lane: number }[] = [];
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
