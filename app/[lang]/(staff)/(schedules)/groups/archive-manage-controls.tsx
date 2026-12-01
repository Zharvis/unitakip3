"use client";

// Inline Rename and confirmed Delete controls for Archived plans on Group and Club plan editors.
import { useEffect, useId, useRef, useState } from "react";
import { Pencil, Save, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { btn, input, label } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import type { GroupPlanArchive } from "@/modules/schedules/group-plan";
import { ARCHIVE_NAME_MAX } from "@/modules/schedules/plan-entry";
import { deleteArchivedPlan, renameArchivedPlan } from "./actions";
import { ArchivedPlansCard } from "./archived-plans";

/**
 * Editable Archived plans card for Group and Club plan editors: wraps `ArchivedPlansCard` on the
 * client side so `renderActions` stays inside the client boundary.
 */
export function ArchivedPlansEditor({ archives }: { archives: GroupPlanArchive[] }) {
  return (
    <ArchivedPlansCard
      archives={archives}
      renderActions={(archive) => <ArchiveManageControls archive={archive} />}
    />
  );
}

/** Inline Rename form and native modal Delete confirmation for one Archived plan. */
export function ArchiveManageControls({ archive }: { archive: GroupPlanArchive }) {
  const { t, f } = useI18n();
  const [renaming, setRenaming] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const panelId = useId();
  const inputId = useId();
  const hintId = useId();
  const renameBtnRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const displayLabel = archive.name ?? f.date(archive.archived_at);

  useEffect(() => {
    if (renaming) inputRef.current?.focus();
  }, [renaming]);

  const closeRename = () => {
    setRenaming(false);
    requestAnimationFrame(() => renameBtnRef.current?.focus());
  };

  return (
    <>
      <button
        ref={renameBtnRef}
        type="button"
        aria-expanded={renaming}
        aria-controls={renaming ? panelId : undefined}
        onClick={() => setRenaming((open) => !open)}
        className={btn.secondary}
      >
        <Pencil aria-hidden />
        {t("groups.archives.rename")}
      </button>

      <button type="button" onClick={() => setConfirmingDelete(true)} className={btn.danger}>
        <Trash2 aria-hidden />
        {t("groups.archives.delete")}
      </button>

      {renaming && (
        <div
          id={panelId}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              closeRename();
            }
          }}
          className="basis-full rounded-[var(--radius-card)] bg-sunken p-3"
        >
          <ActionForm
            key={`${archive.id}-${archive.name ?? ""}`}
            action={renameArchivedPlan.bind(null, archive.id)}
            onSuccess={closeRename}
            fields={{ "errors.archiveNameTooLong": "name" }}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-col gap-1">
              <label htmlFor={inputId} className={label}>
                {t("groups.plan.archiveName")}
              </label>
              <input
                ref={inputRef}
                id={inputId}
                name="name"
                type="text"
                defaultValue={archive.name ?? ""}
                maxLength={ARCHIVE_NAME_MAX}
                placeholder={t("groups.plan.archiveNamePlaceholder")}
                aria-describedby={hintId}
                enterKeyHint="done"
                className={input}
              />
              <p id={hintId} className="text-xs text-mute">
                {t("groups.archives.renameHint")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button type="button" onClick={closeRename} className={btn.ghost}>
                {t("common.cancel")}
              </button>
              <SubmitButton>
                <Save aria-hidden />
                {t("common.save")}
              </SubmitButton>
            </div>
          </ActionForm>
        </div>
      )}

      {confirmingDelete && (
        <Dialog title={t("groups.archives.deleteDialogTitle")} onClose={() => setConfirmingDelete(false)}>
          <ActionForm
            action={deleteArchivedPlan.bind(null, archive.id)}
            onSuccess={() => setConfirmingDelete(false)}
            className="flex flex-col gap-4"
          >
            <p className="text-sm text-ink">{t("groups.archives.deleteConfirm", { name: displayLabel })}</p>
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
