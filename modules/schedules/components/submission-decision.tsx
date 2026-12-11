"use client";

import { Check, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/client";
import { MAX_REASON_LENGTH } from "@/modules/schedules/uni-plan-submission-limits";
import { confirmSubmission, rejectSubmission } from "@/app/[lang]/(staff)/(schedules)/submissions/actions";

/**
 * Confirm or reject a pending Uni plan submission: Confirm (the view's primary action), then an
 * optional reason and Reject. Used on the student page's review panel and the full review page.
 */
export function SubmissionDecision({ id, name }: { id: number; name: string }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <ActionForm action={confirmSubmission} confirm={t("submissions.confirmPrompt", { name })} className="flex flex-wrap gap-2">
        <input type="hidden" name="id" value={id} />
        <SubmitButton>
          <Check aria-hidden />
          {t("submissions.confirm")}
        </SubmitButton>
      </ActionForm>
      <ActionForm action={rejectSubmission} className="flex min-w-0 flex-1 basis-80 flex-wrap items-end gap-3">
        <input type="hidden" name="id" value={id} />
        <Field className="flex-1 basis-56">
          <FieldLabel>{t("submissions.reason")}</FieldLabel>
          <Input name="reason" maxLength={MAX_REASON_LENGTH} placeholder={t("common.optional")} />
        </Field>
        <SubmitButton variant="danger">
          <X aria-hidden />
          {t("submissions.reject")}
        </SubmitButton>
      </ActionForm>
    </div>
  );
}
