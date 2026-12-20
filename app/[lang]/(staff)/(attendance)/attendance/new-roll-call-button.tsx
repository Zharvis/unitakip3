"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { usePageAction } from "@/components/page-actions";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import type { PickerTitle } from "@/modules/attendance/components/title-picker";
import { NewRollCallDialog } from "./new-roll-call-dialog";

/** New roll call: opens the title picker, which starts a Roll call for all active students once a title is confirmed. */
export function NewRollCallButton({ titles }: { titles: readonly PickerTitle[] }) {
  const { t } = useI18n();
  const [picking, setPicking] = useState(false);
  const pick = () => setPicking(true);

  // On a phone the floating button starts it (second, after "Continue roll call" when one is open).
  usePageAction({ key: "new", label: t("attendance.overview.new"), icon: <Plus />, order: 1, run: pick });

  return (
    <>
      <Button variant="primary" onClick={pick} aria-haspopup="dialog" className="max-md:hidden">
        <Plus aria-hidden />
        {t("attendance.overview.new")}
      </Button>
      {picking && <NewRollCallDialog titles={titles} onClose={() => setPicking(false)} />}
    </>
  );
}
