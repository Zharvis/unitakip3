"use client";

import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { usePageAction } from "@/components/page-actions";
import { useI18n } from "@/lib/i18n/client";
import { Toast, type ToastState } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { createRollCall } from "./actions";

/** One-click button that immediately creates an open Roll call for all active students and opens it. */
export function NewRollCallButton() {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const [toast, setToast] = useState<ToastState | null>(null);

  const onCreate = () => {
    // The floating button stays pressable while this runs: one Roll call per press.
    if (pending) return;
    start(async () => {
      const res = await callAction(createRollCall);
      if (res?.error) {
        const text = t.message(res.error);
        setToast((prev) => ({ id: (prev?.id ?? 0) + 1, tone: "error", text }));
      }
    });
  };

  // On a phone the floating button starts it (second, after "Continue roll call" when one is open).
  usePageAction({ key: "new", label: t("attendance.overview.new"), icon: <Plus />, order: 1, run: onCreate });

  return (
    <>
      <Button variant="primary" onClick={onCreate} disabled={pending} className="max-md:hidden">
        <Plus aria-hidden />
        {t("attendance.overview.new")}
      </Button>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
