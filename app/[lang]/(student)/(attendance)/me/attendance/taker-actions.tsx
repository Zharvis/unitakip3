"use client";

import { useState } from "react";
import { ListChecks, Plus } from "lucide-react";
import { usePageAction } from "@/components/page-actions";
import { useI18n } from "@/lib/i18n/client";
import type { PickerTitle } from "@/modules/attendance/components/title-picker";
import { NewRollCallDialog } from "@/app/[lang]/(staff)/(attendance)/attendance/new-roll-call-dialog";

/**
 * Registers phone floating page actions on My attendance for a Roll call taker (ADR 0008, ADR 0016):
 * main action opens New roll call's title picker, second action opens the Roll calls list (`/attendance`).
 */
export function RollCallTakerActions({ titles }: { titles: readonly PickerTitle[] }) {
  const { t } = useI18n();
  const [picking, setPicking] = useState(false);

  usePageAction({ key: "new", label: t("attendance.overview.new"), icon: <Plus />, order: 0, run: () => setPicking(true) });
  usePageAction({ key: "roll-calls", label: t("attendance.nav.rollCalls"), icon: <ListChecks />, order: 1, href: "/attendance" });

  return picking ? <NewRollCallDialog titles={titles} onClose={() => setPicking(false)} /> : null;
}
