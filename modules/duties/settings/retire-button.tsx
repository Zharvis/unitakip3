"use client";

import { useRef, useState } from "react";
import { Archive } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";

/**
 * A Duty type editor's Retire button, inside the form that retires it: asks first, stating how
 * many active and draft assignments will be removed (and noting that archived plans stay
 * untouched); confirming submits that form.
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
      <Button ref={opener} variant="ghost" onClick={() => setOpen(true)}>
        <Archive aria-hidden />
        {t("duties.settings.retire")}
      </Button>

      {open && (
        <ConfirmDialog
          title={t("duties.settings.retireTitle")}
          description={
            <>
              {hasAssignments
                ? t("duties.settings.retireConfirmCounts", {
                    name,
                    active: activeCount,
                    draft: draftCount,
                  })
                : t("duties.settings.retireConfirmUnused", { name })}
              <span className="mt-2 block text-xs text-mute">{t("duties.settings.retireArchiveNote")}</span>
            </>
          }
          confirmLabel={t("duties.settings.retire")}
          variant="danger"
          onConfirm={() => opener.current?.form?.requestSubmit()}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
