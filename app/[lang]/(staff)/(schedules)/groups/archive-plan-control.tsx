"use client";

// "Archive plan" button + modal Dialog on Group and Club plan editors: snapshots the
// non-empty active plan with an optional name and clears the active timetable atomically.
import { useState } from "react";
import { Archive } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import { archiveGroupPlan } from "./plan-actions";
import { ArchiveNameForm } from "./archive-name-form";

export function ArchivePlanControl({ groupId }: { groupId: number }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Archive aria-hidden />
        {t("groups.plan.archive")}
      </Button>

      {open && (
        <Dialog title={t("groups.plan.archiveDialogTitle")} onClose={() => setOpen(false)}>
          <ArchiveNameForm
            action={archiveGroupPlan.bind(null, groupId)}
            name="name"
            label={t("groups.plan.archiveName")}
            hint={t("groups.plan.archiveNameHint")}
            note={t("groups.plan.archiveNote")}
            submit={
              <>
                <Archive aria-hidden />
                {t("groups.plan.archive")}
              </>
            }
            onSuccess={() => setOpen(false)}
            onCancel={() => setOpen(false)}
          />
        </Dialog>
      )}
    </>
  );
}
