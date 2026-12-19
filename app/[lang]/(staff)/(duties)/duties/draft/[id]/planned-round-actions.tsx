"use client";

import { useState, type ReactNode } from "react";
import { Send, Trash2, Undo2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import {
  deletePlannedRoundAction,
  publishPlannedRoundNowAction,
  unschedulePlannedRoundAction,
} from "../../actions";

type Ask = "publish" | "unschedule" | "delete";

/**
 * A Planned round's commands (ADR 0018), each confirmed in a popup. The round's `updatedAt` as the
 * page loaded it goes along, so a round someone changed meanwhile is refused inside the popup.
 */
export function PlannedRoundActions({
  planId,
  expectedUpdatedAt,
  roundTitle,
  draftOpen,
}: {
  planId: number;
  expectedUpdatedAt: string;
  roundTitle: string;
  draftOpen: boolean;
}) {
  const { t } = useI18n();
  const [ask, setAsk] = useState<Ask | null>(null);
  const close = () => setAsk(null);
  const confirm = (
    action: (p: ActionState, form: FormData) => Promise<ActionState>,
    title: string,
    body: string,
    submit: ReactNode,
  ) => (
    <Dialog title={title} onClose={close} swipeToClose>
      <ActionForm action={action} className="flex flex-col gap-4">
        <input type="hidden" name="planId" value={planId} />
        <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} />
        <p className="text-sm text-ink">{body}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={close} data-autofocus>
            {t("common.cancel")}
          </Button>
          {submit}
        </div>
      </ActionForm>
    </Dialog>
  );

  return (
    <>
      <Button variant="primary" onClick={() => setAsk("publish")}>
        <Send aria-hidden />
        {t("duties.planned.publishNow")}
      </Button>
      <Button variant="secondary" disabled={draftOpen} onClick={() => setAsk("unschedule")}>
        <Undo2 aria-hidden />
        {t("duties.planned.unschedule")}
      </Button>
      <Button variant="danger" onClick={() => setAsk("delete")}>
        <Trash2 aria-hidden />
        {t("duties.planned.delete")}
      </Button>
      {draftOpen && <p className="w-full text-xs text-mute">{t("duties.planned.unscheduleBlocked")}</p>}

      {ask === "publish" &&
        confirm(
          publishPlannedRoundNowAction,
          t("duties.planned.publishNowTitle"),
          t("duties.planned.publishNowBody", { round: roundTitle }),
          <SubmitButton>
            <Send aria-hidden />
            {t("duties.planned.publishNow")}
          </SubmitButton>,
        )}
      {ask === "unschedule" &&
        confirm(
          unschedulePlannedRoundAction,
          t("duties.planned.unschedule"),
          t("duties.planned.unscheduleBody", { round: roundTitle }),
          <SubmitButton variant="secondary">
            <Undo2 aria-hidden />
            {t("duties.planned.unschedule")}
          </SubmitButton>,
        )}
      {ask === "delete" &&
        confirm(
          deletePlannedRoundAction,
          t("duties.planned.deleteTitle"),
          t("duties.planned.deleteBody", { round: roundTitle }),
          <SubmitButton variant="danger">
            <Trash2 aria-hidden />
            {t("duties.planned.deleteConfirm")}
          </SubmitButton>,
        )}
    </>
  );
}
