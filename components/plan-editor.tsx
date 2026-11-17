"use client";

// Calendar-style weekly plan editor: a Mon–Sun time grid. "Add entry", clicking an empty
// hour, or clicking an entry opens a sidebar to create / edit / delete entries.

import { useActionState, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { SubmitButton } from "@/components/action-form";
import { TimeInput } from "@/components/date-time-inputs";
import { Dot, Empty, btn, input, label } from "@/components/ui";
import { TimeGrid, hourTime, type PlanEntry } from "@/components/weekly-plan";
import type { ActionState } from "@/lib/action";
import { WEEKDAY_NUMBERS, hhmm } from "@/lib/time";
import { useI18n } from "@/lib/i18n/client";

type Action = (prev: ActionState, form: FormData) => Promise<ActionState>;
type Location = { id: number; name: string; color: string | null };

type Props = {
  entries: PlanEntry[];
  /** Location choices. Omit for plans whose entries have a fixed location (the uni plan). */
  locations?: Location[];
  /** Shown on every entry when there is no location choice (e.g. the Uni location). */
  fixedLocation?: { name: string; color: string | null } | null;
  /** Hidden fields identifying the owner (e.g. student_id, or group_id + season_id). */
  owner: Record<string, number>;
  addAction: Action;
  updateAction: Action;
  deleteAction: Action;
  defaultTitle?: string;
  titlePlaceholder?: string;
};

/** What the sidebar is showing: a new entry (any number of weekdays) or an existing one. */
type Draft = {
  entry: PlanEntry | null;
  weekdays: number[];
  start: string;
  end: string;
};

export function PlanEditor(props: Props) {
  const { entries, locations } = props;
  const { t, f } = useI18n();
  const [draft, setDraft] = useState<Draft | null>(null);
  // Bumped on every open so the sidebar form remounts with fresh defaults.
  const [openCount, setOpenCount] = useState(0);

  const open = (d: Draft) => {
    setDraft(d);
    setOpenCount((n) => n + 1);
  };
  const close = () => setDraft(null);

  if (locations && locations.length === 0) {
    return <Empty>{t("plan.needLocation")}</Empty>;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-slate-500">{t("plan.hint")}</p>
        <button
          type="button"
          onClick={() => open({ entry: null, weekdays: f.workdays, start: "08:00", end: "13:00" })}
          className={btn.primary}
        >
          <Plus aria-hidden />
          {t("plan.addEntry")}
        </button>
      </div>

      <TimeGrid
        entries={entries}
        locations={locations}
        fixedLocation={props.fixedLocation}
        selectedId={draft?.entry?.id ?? null}
        onEntryClick={(e) =>
          open({ entry: e, weekdays: [e.weekday], start: hhmm(e.start_time), end: hhmm(e.end_time) })
        }
        onSlotClick={(weekday, hour) =>
          open({ entry: null, weekdays: [weekday], start: hourTime(hour), end: hour >= 23 ? "23:59" : hourTime(hour + 1) })
        }
      />

      {draft && (
        <div className="fixed inset-0 z-40">
          <div className="absolute inset-0 bg-slate-900/20" onClick={close} aria-hidden />
          <aside
            role="dialog"
            aria-modal
            aria-label={draft.entry ? t("plan.editEntry") : t("plan.newEntry")}
            onKeyDown={(e) => e.key === "Escape" && close()}
            className="absolute inset-y-0 end-0 w-full max-w-sm border-s border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <EntryForm key={openCount} {...props} draft={draft} onClose={close} />
          </aside>
        </div>
      )}
    </div>
  );
}

// ── Sidebar form ──────────────────────────────────────────────

function EntryForm({
  draft,
  onClose,
  locations,
  owner,
  addAction,
  updateAction,
  deleteAction,
  defaultTitle,
  titlePlaceholder,
}: Props & { draft: Draft; onClose: () => void }) {
  const { t, f } = useI18n();
  const entry = draft.entry;
  const editing = entry !== null;
  const [days, setDays] = useState(draft.weekdays);
  const [start, setStart] = useState(draft.start);
  const [end, setEnd] = useState(draft.end);

  // Close the sidebar once the server accepted the change.
  const closeOnOk =
    (action: Action): Action =>
    async (prev, form) => {
      const res = await action(prev, form);
      if (res?.ok) onClose();
      return res;
    };
  const [saveState, save] = useActionState(closeOnOk(editing ? updateAction : addAction), null);
  const [deleteState, remove] = useActionState(closeOnOk(deleteAction), null);
  const errorMessage = saveState?.error ?? deleteState?.error;
  const error = errorMessage && t.message(errorMessage);

  const toggleDay = (d: number) =>
    setDays(editing ? [d] : days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b));
  const badTimes = start !== "" && end !== "" && end <= start;

  return (
    <form action={save} className="flex h-full flex-col">
      {editing
        ? <input type="hidden" name="id" value={entry.id} />
        : Object.entries(owner).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {days.map((d) => (
        <input key={d} type="hidden" name="weekday" value={d} />
      ))}

      <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <h2 className="font-semibold">{editing ? t("plan.editEntry") : t("plan.newEntry")}</h2>
        <button type="button" onClick={onClose} className={btn.ghost} title={t("common.close")} aria-label={t("common.close")}>
          <X aria-hidden />
        </button>
      </header>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        <label className={label}>
          {t("common.title")}
          <input
            name="title"
            autoFocus
            defaultValue={editing ? (entry.title ?? "") : defaultTitle}
            placeholder={titlePlaceholder ?? t("common.optional")}
            className={`${input} text-base`}
          />
        </label>

        <fieldset className={label}>
          <legend className="mb-1">{editing ? t("plan.day") : t("plan.days")}</legend>
          <div className="flex flex-wrap gap-1">
            {f.week.map((d) => {
              const on = days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(d)}
                  aria-pressed={on}
                  title={f.weekday(d, "long")}
                  className={`w-11 cursor-pointer rounded-md border py-1 text-xs font-medium ${
                    on
                      ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  {f.weekday(d, "short")}
                </button>
              );
            })}
          </div>
          {!editing && (
            <div className="mt-1 flex gap-3 text-xs font-normal text-slate-500">
              <button type="button" className="cursor-pointer hover:underline" onClick={() => setDays(f.workdays)}>
                {t("plan.workdays")}
              </button>
              <button type="button" className="cursor-pointer hover:underline" onClick={() => setDays([...WEEKDAY_NUMBERS])}>
                {t("plan.everyDay")}
              </button>
              <button type="button" className="cursor-pointer hover:underline" onClick={() => setDays([])}>
                {t("plan.noDays")}
              </button>
            </div>
          )}
        </fieldset>

        <div className="flex items-end gap-2">
          <label className={`${label} flex-1`}>
            {t("common.from")}
            <TimeInput name="start_time" required defaultValue={draft.start} onValue={setStart} className={input} />
          </label>
          <span className="pb-2 text-slate-400">–</span>
          <label className={`${label} flex-1`}>
            {t("common.to")}
            <TimeInput name="end_time" required defaultValue={draft.end} onValue={setEnd} className={input} />
          </label>
        </div>
        {badTimes && <p className="-mt-2 text-xs text-red-600 dark:text-red-400">{t("plan.endAfterStart")}</p>}

        {locations && (
          <fieldset className={label}>
            <legend className="mb-1">{t("common.location")}</legend>
            <div className="flex flex-col gap-1">
              {locations.map((l, i) => (
                <label
                  key={l.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-2.5 py-1.5 text-sm font-normal text-slate-900 has-checked:border-slate-900 has-checked:bg-slate-50 dark:border-slate-800 dark:text-slate-100 dark:has-checked:border-slate-100 dark:has-checked:bg-slate-800"
                >
                  <input
                    type="radio"
                    name="location_id"
                    value={l.id}
                    required
                    defaultChecked={editing ? entry.location_id === l.id : i === 0}
                    className="sr-only"
                  />
                  <Dot color={l.color} />
                  {l.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>

      <footer className="flex items-center gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
        {editing && (
          <button
            type="submit"
            formAction={remove}
            formNoValidate
            onClick={(e) => {
              if (!window.confirm(t("plan.deleteConfirm"))) e.preventDefault();
            }}
            className={btn.danger}
          >
            <Trash2 aria-hidden />
            {t("common.delete")}
          </button>
        )}
        <button type="button" onClick={onClose} className={`${btn.secondary} ms-auto`}>
          {t("common.cancel")}
        </button>
        <SaveButton disabled={days.length === 0 || badTimes}>
          {editing ? t("common.save") : t("plan.addEntries", { count: days.length })}
        </SaveButton>
      </footer>
    </form>
  );
}

function SaveButton({ disabled, children }: { disabled: boolean; children: React.ReactNode }) {
  // SubmitButton shows a spinner while the form is pending; wrap it to also block invalid drafts.
  return disabled ? (
    <button type="button" disabled className={btn.primary}>
      {children}
    </button>
  ) : (
    <SubmitButton>{children}</SubmitButton>
  );
}
