"use client";

// The plan editor's entry form: its state, its save / delete calls (through PlanEditorActions,
// after the same validation as any other entry input) and its fields. The sheet and the floating
// bar in plan-entry-panels.tsx lay the fields out.

import { useState, useTransition } from "react";
import { Minus, Plus } from "lucide-react";
import { TimeInput } from "@/components/date-time-inputs";
import { Dot } from "@/components/ui";
import { runAction, type ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import { WEEKDAY_NUMBERS } from "@/lib/time";
import type { PlanEditorProps } from "@/modules/schedules/components/plan-editor";
import type { GridEntry } from "@/modules/schedules/components/weekly-plan";
import { planEntriesFromForm, planEntryFromForm } from "@/modules/schedules/plan-entry";
import { DAY_END, fromMin, nudgedEnd, nudgedStart, toMin } from "@/modules/schedules/plan-times";

/** What is being edited: a new entry (any number of weekdays) or an existing one. */
export type Draft = { entry: GridEntry | null; weekdays: number[]; start: string; end: string };

/** "45 min", "1.5 hr" in the app's language. */
function useDurationLabel() {
  const { locale } = useI18n();
  return (minutes: number) =>
    minutes < 60
      ? new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "short" }).format(minutes)
      : new Intl.NumberFormat(locale, { style: "unit", unit: "hour", unitDisplay: "short", maximumFractionDigits: 2 }).format(
          minutes / 60,
        );
}

/**
 * The entry form: one draft at a time. `start` and `end` always hold the last valid times (the
 * grid previews them); `typing` says a time field currently holds text that is no time.
 */
export function useEntryForm({ actions, locations, defaultTitle }: PlanEditorProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [title, setTitle] = useState("");
  const [days, setDays] = useState<number[]>([]);
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("09:00");
  const [typing, setTyping] = useState({ start: false, end: false });
  // Bumped to remount a time field after its value changed from outside it.
  const [rev, setRev] = useState({ start: 0, end: 0 });
  const [locationId, setLocationId] = useState<number | null>(null);
  const [error, setError] = useState<Message | null>(null);
  const [pending, startTransition] = useTransition();

  const entry = draft?.entry ?? null;
  const editing = entry !== null;
  const bump = (which: "start" | "end" | "both") =>
    setRev((r) => ({ start: r.start + (which !== "end" ? 1 : 0), end: r.end + (which !== "start" ? 1 : 0) }));

  const setTimes = (s: string, e: string) => {
    setStart(s);
    setEnd(e);
    setTyping({ start: false, end: false });
    bump("both");
  };
  const open = (d: Draft) => {
    setDraft(d);
    setTitle(d.entry ? (d.entry.title ?? "") : (defaultTitle ?? ""));
    setDays(d.weekdays);
    setTimes(d.start, d.end);
    setLocationId(d.entry?.location_id ?? locations?.[0]?.id ?? null);
    setError(null);
  };
  const close = () => setDraft(null);

  const length = toMin(end) - toMin(start);
  /** A typed start: the entry keeps its length. */
  const typeStart = (iso: string) => {
    setTyping((t) => (t.start === !iso ? t : { ...t, start: !iso }));
    if (!iso || iso === start) return;
    setStart(iso);
    if (length > 0) {
      const next = fromMin(Math.min(toMin(iso) + length, DAY_END));
      if (next !== end) {
        setEnd(next);
        bump("end");
      }
    }
  };
  const typeEnd = (iso: string) => {
    setTyping((t) => (t.end === !iso ? t : { ...t, end: !iso }));
    if (iso && iso !== end) setEnd(iso);
  };
  const nudgeStart = (dir: 1 | -1) => {
    const next = nudgedStart(start, end, dir);
    setTimes(next.start, next.end);
  };
  const nudgeEnd = (dir: 1 | -1) => setTimes(start, nudgedEnd(start, end, dir));
  const setLength = (minutes: number) => setTimes(start, fromMin(Math.min(toMin(start) + minutes, DAY_END)));

  const toggleDay = (d: number) =>
    setDays(editing ? [d] : days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b));

  const badTimes = length <= 0;
  const canSave = draft !== null && days.length > 0 && !badTimes && !typing.start && !typing.end && !pending;

  const run = (change: () => Promise<ActionState>) =>
    startTransition(async () => {
      let res = null as ActionState;
      const read = await runAction(async () => {
        res = await change();
      });
      const out = read?.error ? read : res;
      if (out?.ok) close();
      else setError(out?.error ?? null);
    });
  const save = () =>
    run(() => {
      const form = new FormData();
      form.set("title", title);
      form.set("start_time", start);
      form.set("end_time", end);
      for (const d of days) form.append("weekday", String(d));
      const location = locations ? locationId : null;
      return entry
        ? actions.update(entry.id, planEntryFromForm(form), location)
        : actions.add(planEntriesFromForm(form), location);
    });
  const remove = () => {
    if (entry) run(() => actions.remove(entry.id));
  };

  return {
    draft, entry, editing, open, close,
    title, setTitle,
    days, setDays, toggleDay,
    start, end, length, rev, typeStart, typeEnd, nudgeStart, nudgeEnd, setLength, setTimes,
    locationId, setLocationId,
    badTimes, canSave, pending, error, save, remove,
  };
}
export type EntryForm = ReturnType<typeof useEntryForm>;

/** The draft as the grid previews it, or null when nothing is open. */
export function ghostOf(form: EntryForm) {
  if (!form.draft || form.badTimes) return null;
  return { weekdays: form.days, start: form.start, end: form.end, title: form.title, locationId: form.locationId };
}

// ── Fields ────────────────────────────────────────────────────

/** Seven weekday toggles in one row. `size="lg"` gives each a 44px touch target. */
export function DayChips({ form, size = "md" }: { form: EntryForm; size?: "md" | "lg" }) {
  const { f } = useI18n();
  return (
    <div className="grid grid-cols-7 gap-1">
      {f.week.map((d) => {
        const on = form.days.includes(d);
        return (
          <button
            key={d}
            type="button"
            onClick={() => form.toggleDay(d)}
            aria-pressed={on}
            title={f.weekday(d, "long")}
            className={`cursor-pointer rounded-full text-xs font-bold transition-colors ${size === "lg" ? "h-11" : "h-8"} ${
              on ? "bg-pine text-on-pine" : "bg-surface text-ink shadow-[var(--shadow-card)] hover:bg-surface-hover"
            }`}
          >
            {f.weekday(d, "short")}
          </button>
        );
      })}
    </div>
  );
}

/** "Weekdays" / "Every day" shortcuts for a new entry. */
export function DayPresets({ form }: { form: EntryForm }) {
  const { t, f } = useI18n();
  if (form.editing) return null;
  const same = (a: readonly number[]) => a.length === form.days.length && a.every((d) => form.days.includes(d));
  const preset = (label: string, value: readonly number[]) => (
    <button
      type="button"
      aria-pressed={same(value)}
      onClick={() => form.setDays([...value])}
      className="cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold text-mute hover:bg-sunken-hover hover:text-ink aria-pressed:bg-pine-soft aria-pressed:text-pine"
    >
      {label}
    </button>
  );
  return (
    <div className="-ms-2.5 flex gap-1">
      {preset(t("plan.workdays"), f.workdays)}
      {preset(t("plan.everyDay"), WEEKDAY_NUMBERS)}
    </div>
  );
}

/** A time field with 15-minute step buttons either side; typing still works. */
export function TimeStepper({ form, which, size = "md" }: { form: EntryForm; which: "start" | "end"; size?: "md" | "lg" }) {
  const { t } = useI18n();
  const earlier = t("plan.earlier");
  const later = t("plan.later");
  const nudge = which === "start" ? form.nudgeStart : form.nudgeEnd;
  const stepBtn = `flex shrink-0 cursor-pointer items-center justify-center rounded-full text-mute hover:bg-sunken hover:text-ink [&_svg]:size-4 ${
    size === "lg" ? "size-11" : "size-8"
  }`;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-bold text-mute">{which === "start" ? t("common.from") : t("common.to")}</span>
      <div className="flex items-center justify-between rounded-full bg-surface shadow-[var(--shadow-card)] focus-within:ring-2 focus-within:ring-pine/30 has-[[aria-expanded=true]]:ring-2 has-[[aria-expanded=true]]:ring-pine/30">
        <button type="button" onClick={() => nudge(-1)} aria-label={earlier} title={earlier} className={stepBtn}>
          <Minus aria-hidden />
        </button>
        <TimeInput
          key={form.rev[which]}
          required
          fieldClassName="min-w-0 flex-1"
          openClassName=""
          defaultValue={which === "start" ? form.start : form.end}
          onValue={which === "start" ? form.typeStart : form.typeEnd}
          aria-label={which === "start" ? t("common.from") : t("common.to")}
          className={`min-w-0 !w-full bg-transparent py-1.5 text-center font-bold text-ink-strong focus:outline-none ${
            size === "lg" ? "text-base" : "text-sm"
          }`}
        />
        <button type="button" onClick={() => nudge(1)} aria-label={later} title={later} className={stepBtn}>
          <Plus aria-hidden />
        </button>
      </div>
    </div>
  );
}

const LENGTHS = [45, 60, 90, 120, 180];

/** One-tap entry lengths: the end follows the start. */
export function LengthChips({ form }: { form: EntryForm }) {
  const { t } = useI18n();
  const label = useDurationLabel();
  return (
    <div role="group" aria-label={t("plan.length")} className="flex flex-wrap gap-1">
      {LENGTHS.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={form.length === m}
          onClick={() => form.setLength(m)}
          className="cursor-pointer rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink shadow-[var(--shadow-card)] hover:bg-surface-hover aria-pressed:bg-pine-soft aria-pressed:text-pine aria-pressed:shadow-none"
        >
          {label(m)}
        </button>
      ))}
    </div>
  );
}

/** Location choice, for plans that have one (group and club plans). */
export function LocationChoice({ form, locations }: { form: EntryForm; locations: NonNullable<PlanEditorProps["locations"]> }) {
  const { t } = useI18n();
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-xs font-bold text-mute">{t("common.location")}</legend>
      <div className="flex flex-wrap gap-1">
        {locations.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={form.locationId === l.id}
            onClick={() => form.setLocationId(l.id)}
            className="flex cursor-pointer items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-semibold text-ink shadow-[var(--shadow-card)] hover:bg-surface-hover aria-pressed:bg-pine-soft aria-pressed:text-pine aria-pressed:shadow-none"
          >
            <Dot color={l.color} />
            {l.name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Validation and server errors under the fields. */
export function FormError({ form }: { form: EntryForm }) {
  const { t } = useI18n();
  const text = form.badTimes ? t("plan.endAfterStart") : form.error ? t.message(form.error) : null;
  return text ? (
    <p role="alert" className="text-sm font-semibold text-danger">
      {text}
    </p>
  ) : null;
}
