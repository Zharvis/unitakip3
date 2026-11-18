"use client";

// A student's proposed Uni plan. The staff plan editor (PlanEditor) edits it, but its add / update
// / delete actions change a local draft instead of the database, with the same form validation
// as the staff actions. "Send to staff" submits the whole draft at once.

import { useRef, useState } from "react";
import { Send } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PlanEditor, type Action } from "@/components/plan-editor";
import type { PlanEntry } from "@/components/weekly-plan";
import { idField, optStr, runAction, timeRange, weekday, weekdays } from "@/lib/action";
import { hhmm } from "@/lib/time";
import { useI18n } from "@/lib/i18n/client";
import type { SubmissionEntry } from "@/lib/uni-plan-submission";

export function UniPlanDraft({
  initial,
  fixedLocation,
  submitAction,
}: {
  /** The current Uni plan, the starting point of the draft. */
  initial: SubmissionEntry[];
  fixedLocation: { name: string; color: string | null } | null;
  submitAction: Action;
}) {
  const { t } = useI18n();
  // Draft entries get local ids (1, 2, …): the editor needs one to edit an entry.
  const [entries, setEntries] = useState<PlanEntry[]>(() => initial.map((e, i) => ({ ...e, id: i + 1 })));
  const nextId = useRef(initial.length + 1);

  const add: Action = (_p, form) =>
    runAction(async () => {
      const times = timeRange(form);
      const title = optStr(form, "title");
      const added = weekdays(form).map((day) => ({ id: nextId.current++, weekday: day, ...times, title }));
      setEntries((es) => [...es, ...added]);
    });
  const update: Action = (_p, form) =>
    runAction(async () => {
      const id = idField(form, "id");
      const changed = { weekday: weekday(form), ...timeRange(form), title: optStr(form, "title") };
      setEntries((es) => es.map((e) => (e.id === id ? { ...e, ...changed } : e)));
    });
  const remove: Action = (_p, form) =>
    runAction(async () => {
      const id = idField(form, "id");
      setEntries((es) => es.filter((e) => e.id !== id));
    });

  const payload = JSON.stringify(
    entries.map(
      (e): SubmissionEntry => ({ weekday: e.weekday, start_time: hhmm(e.start_time), end_time: hhmm(e.end_time), title: e.title }),
    ),
  );

  return (
    <div className="flex flex-col gap-4">
      <PlanEditor
        entries={entries}
        fixedLocation={fixedLocation}
        owner={{}}
        addAction={add}
        updateAction={update}
        deleteAction={remove}
        titlePlaceholder={t("students.plan.titlePlaceholder")}
      />
      {entries.length === 0 && <p className="text-sm text-mute">{t("myWeek.edit.emptyNote")}</p>}
      <ActionForm action={submitAction} className="flex flex-wrap items-center justify-end gap-2">
        <input type="hidden" name="entries" value={payload} />
        <SubmitButton>
          <Send aria-hidden className="rtl:-scale-x-100" />
          {t("myWeek.edit.submit")}
        </SubmitButton>
      </ActionForm>
    </div>
  );
}
