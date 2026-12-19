"use client";

// Single "Activate" control per Archived plan on Group and Club plan editors:
// - When the active plan is empty (0 entries), clicking Activate submits immediately.
// - When the active plan already has entries, clicking Activate opens an inline confirmation (like
//   Rename) with an optional name for the outgoing active plan; only that form confirms replacing it.
// - If the page was stale (the active plan gained entries since it rendered), the server refuses
//   the immediate activation; the control then opens the inline confirmation with the reason.
import { useState } from "react";
import { Play } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/action";
import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";
import { archiveLabel } from "@/modules/schedules/archive-name";
import type { GroupPlanArchive } from "@/modules/schedules/group-plan";
import { activateArchivedPlan } from "./plan-actions";
import { ArchiveManageControls } from "./archive-manage-controls";
import { ArchiveNameForm, useInlineNamePanel } from "./archive-name-form";
import { ArchivedPlansCard } from "@/modules/schedules/components/archived-plans";

export function ActivateArchiveControl({
  archive,
  hasActiveEntries,
}: {
  archive: GroupPlanArchive;
  hasActiveEntries: boolean;
}) {
  const { t, f } = useI18n();
  const confirm = useInlineNamePanel();
  // The server refused an immediate activation because the active plan has entries now.
  const [stale, setStale] = useState(false);

  if (!hasActiveEntries && !stale) {
    const activateNow = async (prev: ActionState, form: FormData): Promise<ActionState> => {
      const res = await callAction(() => activateArchivedPlan(archive.id, prev, form));
      if (res?.error?.key === "errors.activePlanHasEntries") {
        setStale(true);
        confirm.show();
        return null;
      }
      return res;
    };
    return (
      <ActionForm action={activateNow} className="inline-flex flex-wrap items-center gap-2">
        <SubmitButton variant="secondary">
          <Play aria-hidden />
          {t("groups.archives.activate")}
        </SubmitButton>
      </ActionForm>
    );
  }

  return (
    <>
      <Button {...confirm.toggleProps} variant="secondary">
        <Play aria-hidden />
        {t("groups.archives.activate")}
      </Button>

      {confirm.open && (
        <div {...confirm.panelProps}>
          <ArchiveNameForm
            action={activateArchivedPlan.bind(null, archive.id)}
            hidden={{ replace_active: "on" }}
            name="outgoing_name"
            label={t("groups.archives.outgoingName")}
            hint={t("groups.plan.archiveNameHint")}
            inputRef={confirm.inputRef}
            note={
              <>
                {stale && (
                  <span role="alert" className="mb-1 block text-danger">
                    {t("errors.activePlanHasEntries")}
                  </span>
                )}
                {t("groups.archives.activateNote", { name: archiveLabel(archive, f) })}
              </>
            }
            submit={
              <>
                <Play aria-hidden />
                {t("groups.archives.activateConfirm")}
              </>
            }
            onSuccess={() => {
              setStale(false);
              confirm.close();
            }}
            onCancel={confirm.close}
          />
        </div>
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
