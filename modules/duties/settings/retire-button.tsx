"use client";

import { useState } from "react";
import { Archive } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { retireDutyType } from "./actions";

/**
 * Retire button for a Duty type in Settings: opens a confirmation dialog stating how many active
 * and draft assignments will be removed (and noting that archived plans stay untouched).
 */
export function RetireDutyTypeButton({
  id,
  name,
  activeCount,
  draftCount,
}: {
  id: number;
  name: string;
  activeCount: number;
  draftCount: number;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const hasAssignments = activeCount > 0 || draftCount > 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t("duties.settings.retire")}
        aria-label={t("duties.settings.retire")}
        className={btn.ghostIcon}
      >
        <Archive aria-hidden />
      </button>

      {open && (
        <Dialog title={t("duties.settings.retireTitle")} onClose={() => setOpen(false)} swipeToClose>
          <p className="text-sm text-ink">
            {hasAssignments
              ? t("duties.settings.retireConfirmCounts", {
                  name,
                  active: activeCount,
                  draft: draftCount,
                })
              : t("duties.settings.retireConfirmUnused", { name })}
          </p>
          <p className="text-xs text-mute">{t("duties.settings.retireArchiveNote")}</p>
          <ActionForm
            action={retireDutyType}
            onSuccess={() => setOpen(false)}
            className="flex flex-wrap justify-end gap-2"
          >
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="retired" value="true" />
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
              {t("common.cancel")}
            </button>
            <SubmitButton variant="danger">{t("duties.settings.retire")}</SubmitButton>
          </ActionForm>
        </Dialog>
      )}
    </>
  );
}
