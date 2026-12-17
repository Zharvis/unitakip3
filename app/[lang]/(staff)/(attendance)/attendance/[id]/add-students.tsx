"use client";

import { useState } from "react";
import { ChevronDown, Plus, UserPlus } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Empty } from "@/components/ui";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { StudentChecklist, type ChecklistGroup, type ChecklistStudent } from "@/modules/attendance/components/student-checklist";
import { addStudents } from "../actions";

/**
 * Adding active students while the Roll call is open (or later). The page's refreshes keep what is
 * ticked (minus whoever is no longer addable); only the user's own add starts the list afresh.
 */
export function AddStudents({
  rollCallId,
  addable,
  groups,
}: {
  rollCallId: number;
  addable: readonly ChecklistStudent[];
  groups: readonly ChecklistGroup[];
}) {
  const { t } = useI18n();
  const [added, setAdded] = useState(0);
  return (
    <Collapsible className="group rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)]">
      <CollapsibleTrigger className="flex min-h-12 w-full items-center gap-2 rounded-[var(--radius-room)] px-4 text-start text-sm font-bold">
        <UserPlus aria-hidden className="size-4 text-mute" />
        {t("attendance.take.addStudents")}
        <ChevronDown
          aria-hidden
          className="ms-auto size-4 shrink-0 text-mute transition-transform group-data-open:rotate-180 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      {/* Stays mounted while closed, so what is ticked is still ticked on opening it again. */}
      <CollapsiblePanel keepMounted className="px-4 pb-4">
        {addable.length === 0 ? (
          <Empty>{t("attendance.take.nobodyToAdd")}</Empty>
        ) : (
          <ActionForm action={addStudents.bind(null, rollCallId)} onSuccess={() => setAdded((n) => n + 1)} className="flex flex-col gap-3">
            <StudentChecklist key={added} students={addable} groups={groups} />
            <div className="flex justify-end">
              <SubmitButton variant="secondary">
                <Plus aria-hidden />
                {t("attendance.take.add")}
              </SubmitButton>
            </div>
          </ActionForm>
        )}
      </CollapsiblePanel>
    </Collapsible>
  );
}
