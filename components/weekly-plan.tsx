import { Plus, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TimeInput } from "@/components/date-time-inputs";
import { Dot, Empty, input, label } from "@/components/ui";
import type { ActionState } from "@/lib/action";
import { WEEKDAYS, hhmm } from "@/lib/time";

type Action = (prev: ActionState, form: FormData) => Promise<ActionState>;

export type PlanEntry = {
  id: number;
  weekday: number;
  start_time: string;
  end_time: string;
  title: string | null;
  /** Omitted for uni plan entries: those are always at the Uni location. */
  location?: { name: string; color: string | null } | null;
};

/** Read-only week overview (Mon–Sun columns). With `deleteAction`, each entry gets a remove button. */
export function WeekView({ entries, deleteAction }: { entries: PlanEntry[]; deleteAction?: Action }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 lg:grid-cols-7">
      {WEEKDAYS.map((d) => {
        const day = entries
          .filter((e) => e.weekday === d.value)
          .sort((a, b) => a.start_time.localeCompare(b.start_time));
        return (
          <div key={d.value} className="rounded-md bg-slate-50 p-2 dark:bg-slate-950">
            <h3 className="mb-1 text-xs font-semibold text-slate-500">{d.long}</h3>
            {day.length === 0 && <p className="text-xs text-slate-400">—</p>}
            <ul className="flex flex-col gap-1">
              {day.map((e) => (
                <li
                  key={e.id}
                  className="flex items-start gap-1 rounded border border-slate-200 bg-white p-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono tabular-nums">
                      {hhmm(e.start_time)}–{hhmm(e.end_time)}
                    </div>
                    {e.location && (
                      <div className="flex items-center gap-1">
                        <Dot color={e.location.color} />
                        <span className="truncate">{e.location.name}</span>
                      </div>
                    )}
                    {e.title && <div className="truncate text-slate-500">{e.title}</div>}
                  </div>
                  {deleteAction && (
                    <ActionForm action={deleteAction}>
                      <input type="hidden" name="id" value={e.id} />
                      <SubmitButton variant="dangerIcon" title="Remove entry">
                        <Trash2 aria-hidden />
                      </SubmitButton>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

type EditorProps = {
  entries: PlanEntry[];
  /** Location choices. Omit for plans whose entries have a fixed location (the uni plan). */
  locations?: { id: number; name: string }[];
  /** Hidden fields identifying the owner (e.g. student_id, or group_id + season_id). */
  owner: Record<string, number>;
  addAction: Action;
  deleteAction: Action;
  defaultTitle?: string;
  titlePlaceholder?: string;
};

/** Week overview with remove buttons, plus an "add entry" form. Used on the dedicated plan edit pages. */
export function PlanEditor({
  entries,
  locations,
  owner,
  addAction,
  deleteAction,
  defaultTitle,
  titlePlaceholder = "optional",
}: EditorProps) {
  const hidden = Object.entries(owner).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);

  return (
    <div className="flex flex-col gap-4">
      <WeekView entries={entries} deleteAction={deleteAction} />

      {locations && locations.length === 0 ? (
        <Empty>Add a location first before creating plan entries.</Empty>
      ) : (
        <ActionForm action={addAction} resetOnSuccess className="flex flex-wrap items-end gap-3">
          {hidden}
          <fieldset className={label}>
            <legend className="mb-1">Weekdays</legend>
            <div className="flex flex-wrap gap-2 text-sm font-normal text-slate-900 dark:text-slate-100">
              {WEEKDAYS.map((d) => (
                <label key={d.value} className="inline-flex items-center gap-1">
                  <input type="checkbox" name="weekday" value={d.value} defaultChecked={d.value <= 5} />
                  {d.short}
                </label>
              ))}
            </div>
          </fieldset>
          <label className={label}>
            From
            <TimeInput name="start_time" required defaultValue="08:00" className={input} />
          </label>
          <label className={label}>
            To
            <TimeInput name="end_time" required defaultValue="13:00" className={input} />
          </label>
          {locations && (
            <label className={label}>
              Location
              <select name="location_id" required className={input}>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={label}>
            Title
            <input name="title" defaultValue={defaultTitle} placeholder={titlePlaceholder} className={`${input} w-40`} />
          </label>
          <SubmitButton>
            <Plus aria-hidden />
            Add entry
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
