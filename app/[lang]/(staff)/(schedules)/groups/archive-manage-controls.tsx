"use client";

// Inline Rename and confirmed Delete controls for Archived plans on Group and Club plan editors.
import { useState } from "react";
import { Pencil, Save, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { archiveLabel } from "@/modules/schedules/archive-name";
import type { GroupPlanArchive } from "@/modules/schedules/group-plan";
import { deleteArchivedPlan, renameArchivedPlan } from "./plan-actions";
import { ArchiveNameForm, useInlineNamePanel } from "./archive-name-form";

/** Inline Rename form and native modal Delete confirmation for one Archived plan. */
export function ArchiveManageControls({ archive }: { archive: GroupPlanArchive }) {
  const { t, f } = useI18n();
  const rename = useInlineNamePanel();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  return (
    <>
      <button {...rename.toggleProps} className={btn.secondary}>
        <Pencil aria-hidden />
        {t("groups.archives.rename")}
      </button>

      <button type="button" onClick={() => setConfirmingDelete(true)} className={btn.danger}>
        <Trash2 aria-hidden />
        {t("groups.archives.delete")}
      </button>

      {rename.open && (
        <div {...rename.panelProps}>
          <ArchiveNameForm
            key={`${archive.id}-${archive.name ?? ""}`}
            action={renameArchivedPlan.bind(null, archive.id)}
            name="name"
            label={t("groups.plan.archiveName")}
            hint={t("groups.archives.renameHint")}
            defaultValue={archive.name ?? ""}
            inputRef={rename.inputRef}
            submit={
              <>
                <Save aria-hidden />
                {t("common.save")}
              </>
            }
            onSuccess={rename.close}
            onCancel={rename.close}
          />
        </div>
      )}

      {confirmingDelete && (
        <Dialog title={t("groups.archives.deleteDialogTitle")} onClose={() => setConfirmingDelete(false)}>
          <ActionForm
            action={deleteArchivedPlan.bind(null, archive.id)}
            onSuccess={() => setConfirmingDelete(false)}
            className="flex flex-col gap-4"
          >
            <p className="text-sm text-ink">
              {t("groups.archives.deleteConfirm", { name: archiveLabel(archive, f) })}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className={btn.ghost}
                data-autofocus
              >
                {t("common.cancel")}
              </button>
              <SubmitButton variant="danger">
                <Trash2 aria-hidden />
                {t("groups.archives.deleteAction")}
              </SubmitButton>
            </div>
          </ActionForm>
        </Dialog>
      )}
    </>
  );
}
