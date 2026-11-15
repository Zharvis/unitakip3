import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dot, Empty, input, label } from "@/components/ui";
import type { ActionState } from "@/lib/action";
import { WEEKDAYS, hhmm } from "@/lib/time";

type Action = (prev: ActionState, form: FormData) => Promise<ActionState>;

export type PlanEntry = {
  id: string;
  weekday: number;
  start_time: string;
  end_time: string;
  title: string | null;
  location: { name: string; color: string | null } | null;
};

type Props = {
  entries: PlanEntry[];
  locations: { id: string; name: string }[];
  /** Hidden fields identifying the owner (e.g. student_id, or group_id + season_id). */
  owner: Record<string, string>;
  addAction: Action;
  deleteAction: Action;
  defaultTitle?: string;
};

/** Week overview (Mon–Sun columns) with delete buttons, plus an "add entry" form. */
export function WeeklyPlan({ entries, locations, owner, addAction, deleteAction, defaultTitle }: Props) {
  const hidden = Object.entries(owner).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);

  return (
    <div className="flex flex-col gap-4">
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
                    className="group rounded border border-slate-200 bg-white p-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="font-mono tabular-nums">
                      {hhmm(e.start_time)}–{hhmm(e.end_time)}
                    </div>
                    <div className="flex items-center gap-1">
                      <Dot color={e.location?.color} />
                      <span className="truncate">{e.location?.name}</span>
                    </div>
                    {e.title && <div className="truncate text-slate-500">{e.title}</div>}
                    <ActionForm action={deleteAction}>
                      <input type="hidden" name="id" value={e.id} />
                      <button
                        type="submit"
                        className="mt-1 text-red-600 opacity-60 hover:opacity-100 dark:text-red-400"
                      >
                        Remove
                      </button>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {locations.length === 0 ? (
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
            <input type="time" name="start_time" required defaultValue="08:00" className={input} />
          </label>
          <label className={label}>
            To
            <input type="time" name="end_time" required defaultValue="13:00" className={input} />
          </label>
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
          <label className={label}>
            Title
            <input name="title" defaultValue={defaultTitle} placeholder="optional" className={`${input} w-36`} />
          </label>
          <SubmitButton>Add entry</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
