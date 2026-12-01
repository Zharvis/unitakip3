"use client";

// Single "Activate" control per Archived plan on Group and Club plan editors:
// - When the active plan is empty (0 entries), clicking Activate submits immediately.
// - When the active plan already has entries, clicking Activate opens a native modal <Dialog>
//   confirmation with an optional name field for the outgoing active plan.
import { useState } from "react";
import { Play } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { btn, input, label } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import type { GroupPlanArchive } from "@/modules/schedules/group-plan";
import { ARCHIVE_NAME_MAX } from "@/modules/schedules/plan-entry";
import { activateArchivedPlan } from "./actions";
import { ArchiveManageControls } from "./archive-manage-controls";
import { ArchivedPlansCard } from "./archived-plans";

export function ActivateArchiveControl({
  archive,
  hasActiveEntries,
}: {
  archive: GroupPlanArchive;
  hasActiveEntries: boolean;
}) {
  const { t, f } = useI18n();
  const [open, setOpen] = useState(false);

  if (!hasActiveEntries) {
    return (
      <ActionForm
        action={activateArchivedPlan.bind(null, archive.id)}
        className="inline-flex flex-wrap items-center gap-2"
      >
        <SubmitButton variant="secondary">
          <Play aria-hidden />
          {t("groups.archives.activate")}
        </SubmitButton>
      </ActionForm>
    );
  }

  const archiveLabel = archive.name ?? f.date(archive.archived_at);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.secondary}>
        <Play aria-hidden />
        {t("groups.archives.activate")}
      </button>

      {open && (
        <Dialog title={t("groups.archives.activateDialogTitle")} onClose={() => setOpen(false)}>
          <p className="text-sm text-mute">{t("groups.archives.activateNote", { name: archiveLabel })}</p>
          <ActionForm
            action={activateArchivedPlan.bind(null, archive.id)}
            onSuccess={() => setOpen(false)}
            fields={{ "errors.archiveNameTooLong": "outgoing_name" }}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <label className={label}>
                {t("groups.archives.outgoingName")}
                <input
                  name="outgoing_name"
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
                <Play aria-hidden />
                {t("groups.archives.activateConfirm")}
              </SubmitButton>
            </div>
          </ActionForm>
        </Dialog>
      )}
    </>
  );
}

/** Client wrapper wiring per-archive editor actions into `ArchivedPlansCard`. */
export function EditableArchivedPlansCard({
  archives,
  hasActiveEntries,
}: {
  archives: GroupPlanArchive[];
  hasActiveEntries: boolean;
}) {
  return (
    <ArchivedPlansCard
      archives={archives}
      renderActions={(archive) => (
        <>
          <ActivateArchiveControl archive={archive} hasActiveEntries={hasActiveEntries} />
          <ArchiveManageControls archive={archive} />
        </>
      )}
    />
  );
}
