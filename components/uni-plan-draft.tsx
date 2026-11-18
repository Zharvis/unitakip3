"use client";

// A student's proposed Uni plan. The staff plan editor (PlanEditor) edits it, but its add / update
// / delete actions change a local draft instead of the database, with the same form validation
// as the staff actions. "Send to staff" submits the whole draft at once.

import { useRef, useState } from "react";
import { Send } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PlanEditor, type Action } from "@/components/plan-editor";
import type { GridEntry } from "@/components/weekly-plan";
import { idField, runAction } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import { planEntriesFromForm, planEntryFromForm, type PlanEntry } from "@/lib/plan-entry";

export function UniPlanDraft({
  initial,
  fixedLocation,
  submitAction,
}: {
  /** The current Uni plan, the starting point of the draft. */
  initial: PlanEntry[];
  fixedLocation: { name: string; color: string | null } | null;
  submitAction: Action;
}) {
  const { t } = useI18n();
  // Draft entries get local ids (1, 2, …): the editor needs one to edit an entry.
  const [entries, setEntries] = useState<GridEntry[]>(() => initial.map((e, i) => ({ ...e, id: i + 1 })));
  const nextId = useRef(initial.length + 1);

  const add: Action = (_p, form) =>
    runAction(async () => {
      const added = planEntriesFromForm(form).map((e) => ({ ...e, id: nextId.current++ }));
      setEntries((es) => [...es, ...added]);
    });
  const update: Action = (_p, form) =>
    runAction(async () => {
      const id = idField(form, "id");
      const changed = planEntryFromForm(form);
      setEntries((es) => es.map((e) => (e.id === id ? { ...e, ...changed } : e)));
    });
  const remove: Action = (_p, form) =>
    runAction(async () => {
      const id = idField(form, "id");
      setEntries((es) => es.filter((e) => e.id !== id));
    });

  const payload = JSON.stringify(
    entries.map(({ weekday, start_time, end_time, title }): PlanEntry => ({ weekday, start_time, end_time, title })),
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
