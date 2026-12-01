"use client";

import { useRef, useState } from "react";
import { Archive } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

/**
 * A Duty type editor's Retire button, inside the form that retires it: opens a confirmation dialog
 * stating how many active and draft assignments will be removed (and noting that archived plans
 * stay untouched), whose Retire submits that form.
 */
export function RetireDutyTypeButton({
  name,
  activeCount,
  draftCount,
}: {
  name: string;
  activeCount: number;
  draftCount: number;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const hasAssignments = activeCount > 0 || draftCount > 0;

  return (
    <>
      <button ref={opener} type="button" onClick={() => setOpen(true)} className={btn.ghost}>
        <Archive aria-hidden />
        {t("duties.settings.retire")}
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
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
              {t("common.cancel")}
            </button>
            {/* The dialog sits outside the form in the DOM, so it submits the form the opener is in. */}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                opener.current?.form?.requestSubmit();
              }}
              className={btn.danger}
            >
              {t("duties.settings.retire")}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
