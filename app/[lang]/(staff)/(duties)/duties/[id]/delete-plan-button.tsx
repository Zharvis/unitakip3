"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { deleteArchivedPlanAction } from "../actions";

/**
 * Delete on an archived Duty plan's detail page (ADR 0014): opens a confirmation popup that names
 * the round and warns that later rounds are renumbered. The plan's `updatedAt` as this page loaded
 * it goes along, so a plan someone else changed meanwhile is refused; the action's error
 * ("this plan changed, reload") then shows inside the popup.
 */
export function DeletePlanButton({
  planId,
  expectedUpdatedAt,
  roundTitle,
}: {
  planId: number;
  expectedUpdatedAt: string;
  /** The round as the page names it: title or publish date, with its current round number. */
  roundTitle: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.danger}>
        <Trash2 aria-hidden />
        {t("duties.archive.delete")}
      </button>
      {open && (
        <Dialog title={t("duties.archive.deleteTitle")} onClose={() => setOpen(false)} swipeToClose>
          <ActionForm action={deleteArchivedPlanAction} className="flex flex-col gap-4">
            <input type="hidden" name="planId" value={planId} />
            <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} />
            <div className="flex flex-col gap-2 text-sm">
              <p className="text-ink">{t("duties.archive.deleteBody", { round: roundTitle })}</p>
              <p className="text-warn">{t("duties.archive.deleteRenumber")}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className={btn.secondary} data-autofocus>
                {t("common.cancel")}
              </button>
              <SubmitButton variant="danger">
                <Trash2 aria-hidden />
                {t("duties.archive.deleteConfirm")}
              </SubmitButton>
            </div>
          </ActionForm>
        </Dialog>
      )}
    </>
  );
}
