"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import { deleteArchivedPlanAction } from "../../actions";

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
      <Button variant="danger" onClick={() => setOpen(true)}>
        <Trash2 aria-hidden />
        {t("duties.archive.delete")}
      </Button>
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
              <Button variant="secondary" onClick={() => setOpen(false)} data-autofocus>
                {t("common.cancel")}
              </Button>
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
