"use client";

// "Archive plan" button + native modal <Dialog> on Group and Club plan editors: snapshots the
// non-empty active plan with an optional name and clears the active timetable atomically.
import { useState } from "react";
import { Archive } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { btn, input, label } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { ARCHIVE_NAME_MAX } from "@/modules/schedules/plan-entry";
import { archiveGroupPlan } from "./actions";

export function ArchivePlanControl({ groupId }: { groupId: number }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.secondary}>
        <Archive aria-hidden />
        {t("groups.plan.archive")}
      </button>

      {open && (
        <Dialog title={t("groups.plan.archiveDialogTitle")} onClose={() => setOpen(false)}>
          <p className="text-sm text-mute">{t("groups.plan.archiveNote")}</p>
          <ActionForm
            action={archiveGroupPlan.bind(null, groupId)}
            onSuccess={() => setOpen(false)}
            fields={{ "errors.archiveNameTooLong": "name" }}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <label className={label}>
                {t("groups.plan.archiveName")}
                <input
                  name="name"
                  data-autofocus
                  maxLength={ARCHIVE_NAME_MAX}
                  placeholder={t("groups.plan.archiveNamePlaceholder")}
                  className={input}
                />
              </label>
              <p className="text-xs text-mute">{t("groups.plan.archiveNameHint")}</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
                {t("common.cancel")}
              </button>
              <SubmitButton>
                <Archive aria-hidden />
                {t("groups.plan.archive")}
              </SubmitButton>
            </div>
          </ActionForm>
        </Dialog>
      )}
    </>
  );
}
