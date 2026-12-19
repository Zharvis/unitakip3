"use client";

// The plan editor's entry form: its state, its save / delete calls (through PlanEditorActions,
// after the same validation as any other entry input, reported to the page's save status) and its
// fields. An existing entry's change can also go to the same entry on its other weekdays. The sheet and the floating
// bar in plan-entry-panels.tsx lay the fields out.

import { useId, useState, useTransition } from "react";
import { Minus, Plus } from "lucide-react";
import { TimeField } from "@/components/date-time-inputs";
import { Dot } from "@/components/ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Toggle, ToggleGroup } from "@/components/ui/toggle";
import { runAction, type ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import { WEEKDAY_NUMBERS } from "@/lib/time";
import type { PlanEditorProps } from "@/modules/schedules/components/plan-editor";
import type { GridEntry } from "@/modules/schedules/components/weekly-plan";
import { planEntriesFromForm, planEntryFromForm, sameEntryOtherDays } from "@/modules/schedules/plan-entry";
import { useSaveTracker } from "@/modules/schedules/components/save-status";
import { DAY_END, fromMin, nudgedEnd, nudgedStart, toMin } from "@/modules/schedules/plan-times";
import { Tip } from "@/components/ui/tooltip";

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
export function useEntryForm({ entries, actions, locations, defaultTitle }: PlanEditorProps) {
  const track = useSaveTracker();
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
  // The same entry on its other weekdays (when editing one), and whether the change goes there too.
  const [others, setOthers] = useState<GridEntry[]>([]);
  const [alsoOthers, setAlsoOthers] = useState(false);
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
    setOthers(d.entry ? sameEntryOtherDays(d.entry, entries) : []);
    setAlsoOthers(false);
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

  /** The entries a change goes to: the one being edited, and its other weekdays if asked. */
  const targets = entry ? [entry, ...(alsoOthers ? others : [])] : [];
  /** One call per target, in order, stopping at the first error. */
  const eachTarget = async (call: (e: GridEntry) => Promise<ActionState>) => {
    let res: ActionState = null;
    for (const e of targets) {
      res = await track(() => call(e));
      if (res?.error) break;
    }
    return res;
  };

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
      if (!entry) {
        const added = planEntriesFromForm(form);
        return track(() => actions.add(added, location));
      }
      const changed = planEntryFromForm(form);
      // The other weekdays keep their own day (the day can't change while they are included).
      return eachTarget((e) => actions.update(e.id, { ...changed, weekday: e.weekday }, location));
    });
  const remove = () => {
    if (entry) run(() => eachTarget((e) => actions.remove(e.id)));
  };
  const toggleOthers = (on: boolean) => {
    setAlsoOthers(on);
    if (on && entry) setDays([entry.weekday]);
  };

  return {
    draft, entry, editing, open, close,
    title, setTitle,
    days, setDays, toggleDay,
    start, end, length, rev, typeStart, typeEnd, nudgeStart, nudgeEnd, setLength, setTimes,
    locationId, setLocationId,
    others, alsoOthers, toggleOthers, targets,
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

/**
 * Seven weekday toggles in one row: any number of days for a new entry, exactly one for an
 * existing one. `size="lg"` gives each a 44px touch target.
 */
export function DayChips({ form, size = "md" }: { form: EntryForm; size?: "md" | "lg" }) {
  const { t, f } = useI18n();
  return (
    <ToggleGroup
      multiple
      aria-label={form.editing ? t("plan.day") : t("plan.days")}
      // Applying to the entry's other weekdays too: they are shown, and the day stays.
      value={(form.alsoOthers ? [...form.days, ...form.others.map((e) => e.weekday)] : form.days).map(String)}
      disabled={form.alsoOthers}
      onValueChange={(value) => {
        const next = value.map(Number);
        if (!form.editing) return form.setDays(next.sort((a, b) => a - b));
        // An existing entry moves to the day pressed; its own day can't be unpressed.
        const picked = next.find((d) => !form.days.includes(d));
        if (picked !== undefined) form.setDays([picked]);
      }}
      className="grid grid-cols-7 gap-1"
    >
      {f.week.map((d) => (
        <Tip key={d} label={f.weekday(d, "long")} describe>
          <Toggle
            value={String(d)}
            className={`rounded-full bg-surface text-xs font-bold text-ink shadow-[var(--shadow-card)] transition-colors hover:bg-surface-hover data-pressed:bg-pine data-pressed:text-on-pine data-pressed:shadow-none data-pressed:hover:bg-pine ${
              size === "lg" ? "h-11" : "h-8"
            }`}
          >
            {f.weekday(d, "short")}
          </Toggle>
        </Tip>
      ))}
    </ToggleGroup>
  );
}

/** For an existing entry with the same entry on other weekdays: apply the change there too. */
export function OtherDaysChoice({ form }: { form: EntryForm }) {
  const { t, f, locale } = useI18n();
  if (form.others.length === 0) return null;
  const days = new Intl.ListFormat(locale, { type: "conjunction", style: "long" }).format(
    form.others.map((e) => f.weekday(e.weekday, "short")),
  );
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
      <Checkbox checked={form.alsoOthers} onCheckedChange={(on) => form.toggleOthers(on === true)} />
      {t("plan.alsoOtherDays", { days })}
    </label>
  );
}

/** "Weekdays" / "Every day" shortcuts for a new entry. */
export function DayPresets({ form }: { form: EntryForm }) {
  const { t, f } = useI18n();
  if (form.editing) return null;
  const same = (a: readonly number[]) => a.length === form.days.length && a.every((d) => form.days.includes(d));
  const preset = (label: string, value: readonly number[]) => (
    <Toggle
      pressed={same(value)}
      onPressedChange={() => form.setDays([...value])}
      className="rounded-full px-2.5 py-1 text-xs font-semibold text-mute hover:bg-sunken-hover hover:text-ink data-pressed:bg-pine-soft data-pressed:text-pine"
    >
      {label}
    </Toggle>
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
    // A Field, so leaving the time empty shows its error below the pill rather than a browser bubble.
    <Field>
      <span className="text-xs font-bold text-mute">{which === "start" ? t("common.from") : t("common.to")}</span>
      <div className="flex items-center justify-between rounded-full bg-surface shadow-[var(--shadow-card)] focus-within:ring-2 focus-within:ring-pine/30">
        <Tip label={earlier}>
          <Button onClick={() => nudge(-1)} aria-label={earlier} className={stepBtn}>
            <Minus aria-hidden />
          </Button>
        </Tip>
        <TimeField
          key={form.rev[which]}
          required
          unstyled
          defaultValue={which === "start" ? form.start : form.end}
          onValueChange={(v) => (which === "start" ? form.typeStart : form.typeEnd)(v ?? "")}
          aria-label={which === "start" ? t("common.from") : t("common.to")}
          className={`flex min-w-0 flex-1 justify-center py-1.5 font-bold text-ink-strong tabular-nums ${
            size === "lg" ? "text-base" : "text-sm"
          }`}
        />
        <Tip label={later}>
          <Button onClick={() => nudge(1)} aria-label={later} className={stepBtn}>
            <Plus aria-hidden />
          </Button>
        </Tip>
      </div>
    </Field>
  );
}

const LENGTHS = [45, 60, 90, 120, 180];

const choiceChip =
  "rounded-full bg-surface font-semibold text-ink shadow-[var(--shadow-card)] hover:bg-surface-hover data-pressed:bg-pine-soft data-pressed:text-pine data-pressed:shadow-none";

/** One-tap entry lengths: the end follows the start. */
export function LengthChips({ form }: { form: EntryForm }) {
  const { t } = useI18n();
  const label = useDurationLabel();
  return (
    <ToggleGroup
      aria-label={t("plan.length")}
      deselectable={false}
      value={LENGTHS.includes(form.length) ? [String(form.length)] : []}
      onValueChange={([minutes]) => {
        if (minutes) form.setLength(Number(minutes));
      }}
      className="flex flex-wrap gap-1"
    >
      {LENGTHS.map((m) => (
        <Toggle key={m} value={String(m)} className={`${choiceChip} px-2.5 py-1 text-xs`}>
          {label(m)}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

/** Location choice, for plans that have one (group and club plans). */
export function LocationChoice({ form, locations }: { form: EntryForm; locations: NonNullable<PlanEditorProps["locations"]> }) {
  const { t } = useI18n();
  const labelId = useId();
  return (
    <div className="flex flex-col">
      <span id={labelId} className="mb-1 text-xs font-bold text-mute">
        {t("common.location")}
      </span>
      <ToggleGroup
        aria-labelledby={labelId}
        deselectable={false}
        value={form.locationId === null ? [] : [String(form.locationId)]}
        onValueChange={([id]) => {
          if (id) form.setLocationId(Number(id));
        }}
        className="flex flex-wrap gap-1"
      >
        {locations.map((l) => (
          <Toggle key={l.id} value={String(l.id)} className={`${choiceChip} flex items-center gap-1.5 px-3 py-1.5 text-sm`}>
            <Dot color={l.color} />
            {l.name}
          </Toggle>
        ))}
      </ToggleGroup>
    </div>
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
