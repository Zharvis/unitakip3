"use client";

import { Send, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import type { DraftPublishSummary } from "@/modules/duties/workspace-model";
import { discardDraft, publishDraft } from "../actions";

/** Publish confirmation: how many Students change, the Duty types left unassigned, then Publish. */
export function PublishDraftDialog({
  publishSummary,
  onClose,
}: {
  publishSummary: DraftPublishSummary;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      title={t("duties.draft.publishTitle")}
      onClose={onClose}
      swipeToClose
    >
      <div className="flex flex-col gap-3 text-sm text-ink">
        {publishSummary.changedStudentCount === 0 ? (
          <p>{t("duties.draft.publishNoChanges")}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {publishSummary.updatedStudentCount > 0 && (
              <li>
                {t("duties.draft.publishUpdatedCount", {
                  count: publishSummary.updatedStudentCount,
                })}
              </li>
            )}
            {publishSummary.clearedStudentCount > 0 && (
              <li>
                {t("duties.draft.publishClearedCount", {
                  count: publishSummary.clearedStudentCount,
                })}
              </li>
            )}
          </ul>
        )}

        {publishSummary.unassignedDutyTypes.length > 0 && (
          <Notice tone="amber">
            {t("duties.draft.publishUnassignedWarning", {
              count: publishSummary.unassignedDutyTypes.length,
              names: publishSummary.unassignedDutyTypes
                .map((d) => `[${d.code}] ${d.name}`)
                .join(", "),
            })}
          </Notice>
        )}

        <p className="text-xs text-mute">
          {t(publishSummary.replacesActivePlan ? "duties.draft.publishArchiveNote" : "duties.draft.publishFirstNote")}
        </p>
      </div>

      <ActionForm action={publishDraft} className="flex flex-wrap justify-end gap-2">
        <Button
          onClick={onClose}
          variant="secondary"
        >
          {t("common.cancel")}
        </Button>
        <SubmitButton disabled={!publishSummary.canPublish}>
          <Send aria-hidden />
          {t("duties.draft.publishConfirm")}
        </SubmitButton>
      </ActionForm>
    </Dialog>
  );
}

/** Discard confirmation for the shared draft. */
export function DiscardDraftDialog({ draftId, onClose }: { draftId: number; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog
      title={t("duties.draft.discardTitle")}
      onClose={onClose}
      swipeToClose
    >
      <p className="text-sm text-ink">{t("duties.draft.discardConfirm")}</p>
      <ActionForm action={discardDraft} className="flex flex-wrap justify-end gap-2">
        <input type="hidden" name="draftId" value={draftId} />
        <Button
          onClick={onClose}
          variant="secondary"
        >
          {t("common.cancel")}
        </Button>
        <SubmitButton variant="danger">
          <Trash2 aria-hidden />
          {t("duties.draft.discard")}
        </SubmitButton>
      </ActionForm>
    </Dialog>
  );
}
