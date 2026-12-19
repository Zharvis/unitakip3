"use client";

import { useState, useTransition } from "react";
import { ListChecks, Plus } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { usePageAction } from "@/components/page-actions";
import { Toast, type ToastState } from "@/components/toast";
import { useI18n } from "@/lib/i18n/client";
import { createRollCall } from "@/app/[lang]/(staff)/(attendance)/attendance/actions";

/**
 * Registers phone floating page actions on My attendance for a Roll call taker (ADR 0008, ADR 0016):
 * main action starts a new Roll call, second action opens the Roll calls list (`/attendance`).
 */
export function RollCallTakerActions() {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const [toast, setToast] = useState<ToastState | null>(null);

  const onCreate = () => {
    if (pending) return;
    start(async () => {
      const res = await callAction(createRollCall);
      if (res?.error) {
        const text = t.message(res.error);
        setToast((prev) => ({ id: (prev?.id ?? 0) + 1, tone: "error", text }));
      }
    });
  };

  usePageAction({ key: "new", label: t("attendance.overview.new"), icon: <Plus />, order: 0, run: onCreate });
  usePageAction({ key: "roll-calls", label: t("attendance.nav.rollCalls"), icon: <ListChecks />, order: 1, href: "/attendance" });

  return <Toast toast={toast} onClose={() => setToast(null)} />;
}
