"use client";

// Weekly plan editor. A phone shows one day under a week strip and enters an entry in a sheet
// from the bottom edge; a wide screen shows the week, takes a drag as a new entry and edits it in
// a bar floating under the grid. The selected entry's bottom edge drags to change its length: on
// a wide screen that is the entry open in the bar; on a phone the first tap selects an entry and
// the sheet peeks over the bottom edge until it is pulled up (or tapped, or the entry tapped again).

import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Empty } from "@/components/ui";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import { DayStrip } from "@/modules/schedules/components/day-strip";
import { ghostOf, useEntryForm } from "@/modules/schedules/components/plan-entry-form";
import { EntrySheet, EntryTray, SheetPeek } from "@/modules/schedules/components/plan-entry-panels";
import { TimeGrid, type GridEntry } from "@/modules/schedules/components/weekly-plan";
import type { PlanEntry, PlanEntryChange } from "@/modules/schedules/plan-entry";
import { fromMin, timesOf } from "@/modules/schedules/plan-times";
import { useSaveTracker } from "@/modules/schedules/components/save-status";

/**
 * Where the editor's changes go: staff Server Actions (with the owner bound) or a local draft.
 * Entries arrive validated. `locationId` is the chosen location, or null when the plan has no
 * location choice (the Uni plan).
 */
export type PlanEditorActions = {
  add(entries: PlanEntry[], locationId: number | null): Promise<ActionState>;
  /** Changes one entry, its day included. */
  update(id: number, entry: PlanEntry, locationId: number | null): Promise<ActionState>;
  /** Changes several entries (the same entry on other weekdays) at once, each keeping its day: all or none. */
  updateEach(ids: number[], change: PlanEntryChange, locationId: number | null): Promise<ActionState>;
  /** Removes one entry, or the same entry on several weekdays at once: all or none. */
  remove(ids: number[]): Promise<ActionState>;
};
type Location = { id: number; name: string; color: string | null };

export type PlanEditorProps = {
  entries: GridEntry[];
  /** Location choices. Omit for plans whose entries have a fixed location (the uni plan). */
  locations?: Location[];
  /** Shown on every entry when there is no location choice (e.g. the Uni location). */
  fixedLocation?: { name: string; color: string | null } | null;
  actions: PlanEditorActions;
  defaultTitle?: string;
  titlePlaceholder?: string;
  /**
   * Whether "Add entry" is the page's primary button (One Pine Rule). Off where the page has its
   * own main action (the student's "Send to staff"). While the week view's entry bar is open, its
   * save button is the primary one instead.
   */
  primaryAdd?: boolean;
};

/** The editor's own width (px) from which it shows the week instead of one day: `@2xl` in the classes below. */
const WEEK_FROM = 672;

/** Whether the element is at least `min` px wide (false until measured). */
function useWide(min: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= min));
    observer.observe(el);
    return () => observer.disconnect();
  }, [min]);
  return [ref, wide] as const;
}

export function PlanEditor(props: PlanEditorProps) {
  const { entries, locations, actions, primaryAdd = true } = props;
  const track = useSaveTracker();
  const { t, f } = useI18n();
  const form = useEntryForm(props);
  const { draft, close } = form;
  const [day, setDay] = useState(f.week[0]);
  // Day view: the entry a tap selected (it shows the resize grip, and the sheet peeks).
  const [picked, setPicked] = useState<number | null>(null);
  const [resizeError, setResizeError] = useState<Message | null>(null);
  const [ref, wide] = useWide(WEEK_FROM);

  // The floating bar isn't a dialog: Escape closes it from anywhere.
  useEffect(() => {
    if (!draft || !wide) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, wide, close]);

  if (locations && locations.length === 0) {
    return <Empty>{t("plan.needLocation")}</Empty>;
  }

  const pickedEntry = entries.find((e) => e.id === picked) ?? null;
  const edit = (e: GridEntry) => {
    setPicked(null);
    form.open({ entry: e, weekdays: [e.weekday], start: e.start_time, end: e.end_time });
  };
  /** Free time picked on the grid: a new entry there, or (week view) the open new entry moved there. */
  const place = (weekday: number, startMin: number, endMin: number) => {
    const times = timesOf(startMin, endMin);
    if (wide && draft && !form.editing) {
      form.setDays([weekday]);
      form.setTimes(times.start, times.end);
    } else {
      form.open({ entry: null, weekdays: [weekday], ...times });
    }
  };
  /** The selected entry's bottom edge dragged in the day view: its new end is saved straight away. */
  const resize = async (e: GridEntry, endMin: number) => {
    const res = await track(() =>
      actions.update(
        e.id,
        { weekday: e.weekday, start_time: e.start_time, end_time: fromMin(endMin), title: e.title },
        locations ? (e.location_id ?? null) : null,
      ),
    );
    setResizeError(res?.error ?? null);
  };
  const grid = {
    entries,
    locations,
    fixedLocation: props.fixedLocation,
    ghost: ghostOf(form),
    selectedId: form.entry?.id ?? null,
  };

  return (
    <div ref={ref} className="@container flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-mute @2xl:hidden">{t("plan.hintDay")}</p>
        <p className="hidden text-xs text-mute @2xl:block">{t("plan.hint")}</p>
        <Button
          variant={primaryAdd && !(wide && draft) ? "primary" : "secondary"}
          // The day view adds to the day it shows; the week view to the working days.
          onClick={() => form.open({ entry: null, weekdays: wide ? f.workdays : [day], start: "08:00", end: "09:30" })}
          className="shrink-0"
        >
          <Plus aria-hidden />
          {t("plan.addEntry")}
        </Button>
      </div>

      {resizeError && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {t.message(resizeError)}
        </p>
      )}

      {/* Narrow: one day, picked from the week strip. */}
      <div className="flex flex-col gap-2 @2xl:hidden">
        <DayStrip
          day={day}
          onDay={(d) => {
            setDay(d);
            setPicked(null);
          }}
          counts={(d) => entries.filter((e) => e.weekday === d).length}
        />
        <TimeGrid
          {...grid}
          days={[day]}
          hourPx={56}
          header={false}
          resizableId={picked}
          onEntryClick={(e) => (picked === e.id ? edit(e) : setPicked(e.id))}
          // A tap on free time lets go of the selected entry first.
          onSlotClick={(weekday, minute) => (picked === null ? place(weekday, minute, minute + 60) : setPicked(null))}
          onResize={resize}
        />
        {pickedEntry && !draft && (
          <>
            {/* Room to scroll the grid clear of the peeking sheet. */}
            <div aria-hidden className="h-16" />
            <SheetPeek
              entry={pickedEntry}
              fallbackTitle={
                (pickedEntry.location ?? locations?.find((l) => l.id === pickedEntry.location_id) ?? props.fixedLocation)?.name ?? ""
              }
              onOpen={() => edit(pickedEntry)}
              onDismiss={() => setPicked(null)}
            />
          </>
        )}
      </div>

      {/* Wide: the whole week, drawn on directly. */}
      <div className="hidden @2xl:block">
        <TimeGrid
          {...grid}
          fit
          hourPx={44}
          onEntryClick={edit}
          onSlotClick={(weekday, minute) => place(weekday, minute, minute + 60)}
          onRange={place}
          onGhostResize={(endMin) => form.setTimes(form.start, fromMin(endMin))}
        />
      </div>

      {draft && (wide ? <EntryTray form={form} props={props} /> : <EntrySheet form={form} props={props} />)}
    </div>
  );
}
