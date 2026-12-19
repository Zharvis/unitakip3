"use client";

// A student's proposed Uni plan. The staff plan editor (PlanEditor) edits it, but its actions
// change a local draft instead of the database (the editor has already validated the entries).
// "Send to staff" submits the whole draft at once.

import { useRef, useState } from "react";
import { Send } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PlanEditor, type PlanEditorActions } from "@/modules/schedules/components/plan-editor";
import type { GridEntry } from "@/modules/schedules/components/weekly-plan";
import type { ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import type { PlanEntry } from "@/modules/schedules/plan-entry";

export function UniPlanDraft({
  initial,
  fixedLocation,
  submitAction,
}: {
  /** The current Uni plan, the starting point of the draft. */
  initial: PlanEntry[];
  fixedLocation: { name: string; color: string | null } | null;
  submitAction: (prev: ActionState, form: FormData) => Promise<ActionState>;
}) {
  const { t } = useI18n();
  // Draft entries get local ids (1, 2, …): the editor needs one to edit an entry.
  const [entries, setEntries] = useState<GridEntry[]>(() => initial.map((e, i) => ({ ...e, id: i + 1 })));
  const nextId = useRef(initial.length + 1);

  const ok = { ok: true } as const;
  const actions: PlanEditorActions = {
    async add(added) {
      const withIds = added.map((e) => ({ ...e, id: nextId.current++ }));
      setEntries((es) => [...es, ...withIds]);
      return ok;
    },
    async update(id, changed) {
      setEntries((es) => es.map((e) => (e.id === id ? { ...e, ...changed } : e)));
      return ok;
    },
    async updateEach(ids, change) {
      setEntries((es) => es.map((e) => (ids.includes(e.id) ? { ...e, ...change } : e)));
      return ok;
    },
    async remove(ids) {
      setEntries((es) => es.filter((e) => !ids.includes(e.id)));
      return ok;
    },
  };

  const payload = JSON.stringify(
    entries.map(({ weekday, start_time, end_time, title }): PlanEntry => ({ weekday, start_time, end_time, title })),
  );

  return (
    <div className="flex flex-col gap-4">
      <PlanEditor
        entries={entries}
        fixedLocation={fixedLocation}
        actions={actions}
        primaryAdd={false}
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
