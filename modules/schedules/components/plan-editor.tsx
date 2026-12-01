"use client";

// Calendar-style weekly plan editor: a Mon–Sun time grid. "Add entry", clicking an empty
// hour, or clicking an entry opens a modal sidebar to create / edit / delete entries.

import { useActionState, useId, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { SubmitButton } from "@/components/action-form";
import { useModalDialog } from "@/components/dialog";
import { TimeInput } from "@/components/date-time-inputs";
import { Dot, Empty, btn, input, label } from "@/components/ui";
import { TimeGrid, hourTime, type GridEntry } from "@/modules/schedules/components/weekly-plan";
import { idField, runAction, type ActionState } from "@/lib/action";
import { planEntriesFromForm, planEntryFromForm, type PlanEntry } from "@/modules/schedules/plan-entry";
import { WEEKDAY_NUMBERS } from "@/lib/time";
import { useI18n } from "@/lib/i18n/client";

/**
 * Where the editor's changes go: staff Server Actions (with the owner bound) or a local draft.
 * Entries arrive validated. `locationId` is the chosen location, or null when the plan has no
 * location choice (the Uni plan).
 */
export type PlanEditorActions = {
  add(entries: PlanEntry[], locationId: number | null): Promise<ActionState>;
  update(id: number, entry: PlanEntry, locationId: number | null): Promise<ActionState>;
  remove(id: number): Promise<ActionState>;
};
type Location = { id: number; name: string; color: string | null };

type Props = {
  entries: GridEntry[];
  /** Location choices. Omit for plans whose entries have a fixed location (the uni plan). */
  locations?: Location[];
  /** Shown on every entry when there is no location choice (e.g. the Uni location). */
  fixedLocation?: { name: string; color: string | null } | null;
  actions: PlanEditorActions;
  defaultTitle?: string;
  titlePlaceholder?: string;
};

/** What the sidebar is showing: a new entry (any number of weekdays) or an existing one. */
type Draft = {
  entry: GridEntry | null;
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
        <p className="text-xs text-mute">{t("plan.hint")}</p>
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
          open({ entry: e, weekdays: [e.weekday], start: e.start_time, end: e.end_time })
        }
        onSlotClick={(weekday, hour) =>
          open({ entry: null, weekdays: [weekday], start: hourTime(hour), end: hour >= 23 ? "23:59" : hourTime(hour + 1) })
        }
      />

      {draft && <EntrySidebar key={openCount} {...props} draft={draft} onClose={close} />}
    </div>
  );
}

// ── Sidebar ───────────────────────────────────────────────────

type SidebarProps = Props & { draft: Draft; onClose: () => void };

/** A native modal <dialog> along the end edge, open while mounted (see `useModalDialog`). */
function EntrySidebar(props: SidebarProps) {
  const modal = useModalDialog(props.onClose);
  const titleId = useId();
  return (
    <dialog
      // The form fills the dialog box, so a click on the dialog itself is one on the backdrop.
      {...modal}
      aria-labelledby={titleId}
      className="my-0 ms-auto me-0 h-dvh max-h-none w-full max-w-sm overscroll-contain border-0 border-s border-line bg-surface p-0 text-ink shadow-[var(--shadow-lift)] backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-scrim"
    >
      <EntryForm {...props} titleId={titleId} />
    </dialog>
  );
}

function EntryForm({
  draft,
  onClose,
  locations,
  actions,
  defaultTitle,
  titlePlaceholder,
  titleId,
}: SidebarProps & { titleId: string }) {
  const { t, f } = useI18n();
  const entry = draft.entry;
  const editing = entry !== null;
  const [days, setDays] = useState(draft.weekdays);
  const [start, setStart] = useState(draft.start);
  const [end, setEnd] = useState(draft.end);

  // Reads the form (a validation error shows without calling `actions`), then closes the sidebar
  // once the change was accepted.
  const submit =
    (change: (form: FormData) => Promise<ActionState>) =>
    async (_prev: ActionState, form: FormData): Promise<ActionState> => {
      let res = null as ActionState;
      const read = await runAction(async () => {
        res = await change(form);
      });
      const out = read?.error ? read : res;
      if (out?.ok) onClose();
      return out;
    };
  const locationOf = (form: FormData) => (locations ? idField(form, "location_id") : null);
  const [saveState, save] = useActionState(
    submit((form) =>
      editing
        ? actions.update(entry.id, planEntryFromForm(form), locationOf(form))
        : actions.add(planEntriesFromForm(form), locationOf(form)),
    ),
    null,
  );
  const [deleteState, remove] = useActionState(
    submit(() => (editing ? actions.remove(entry.id) : Promise.resolve(null))),
    null,
  );
  const errorMessage = saveState?.error ?? deleteState?.error;
  const error = errorMessage && t.message(errorMessage);

  const toggleDay = (d: number) =>
    setDays(editing ? [d] : days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b));
  const badTimes = start !== "" && end !== "" && end <= start;

  return (
    <form action={save} className="flex h-full flex-col">
      {days.map((d) => (
        <input key={d} type="hidden" name="weekday" value={d} />
      ))}

      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id={titleId} className="text-base font-bold">{editing ? t("plan.editEntry") : t("plan.newEntry")}</h2>
        <button type="button" onClick={onClose} className={btn.ghost} title={t("common.close")} aria-label={t("common.close")}>
          <X aria-hidden />
        </button>
      </header>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        <label className={label}>
          {t("common.title")}
          <input
            name="title"
            data-autofocus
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
                  className={`w-11 cursor-pointer rounded-full border py-1 text-xs font-bold ${
                    on
                      ? "border-pine bg-pine text-on-pine"
                      : "border-line-strong bg-surface text-ink hover:bg-sunken"
                  }`}
                >
                  {f.weekday(d, "short")}
                </button>
              );
            })}
          </div>
          {!editing && (
            <div className="mt-1 flex gap-3 text-xs font-normal text-mute">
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
          <span className="pb-2 text-faint">–</span>
          <label className={`${label} flex-1`}>
            {t("common.to")}
            <TimeInput name="end_time" required defaultValue={draft.end} onValue={setEnd} className={input} />
          </label>
        </div>
        {badTimes && <p className="-mt-2 text-xs text-danger">{t("plan.endAfterStart")}</p>}

        {locations && (
          <fieldset className={label}>
            <legend className="mb-1">{t("common.location")}</legend>
            <div className="flex flex-col gap-1">
              {locations.map((l, i) => (
                <label
                  key={l.id}
                  className="flex cursor-pointer items-center gap-2 rounded-[0.75rem] border border-line px-2.5 py-1.5 text-sm font-semibold text-ink hover:bg-sunken has-checked:border-pine has-checked:bg-pine-soft"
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
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>

      <footer className="flex items-center gap-2 border-t border-line px-4 py-3">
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
