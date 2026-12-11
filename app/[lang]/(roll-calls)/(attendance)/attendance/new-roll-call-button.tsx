"use client";

import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { Toast, type ToastState } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { createRollCall } from "./actions";

/** One-click button that immediately creates an open Roll call for all active students and opens it. */
export function NewRollCallButton() {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const [toast, setToast] = useState<ToastState | null>(null);

  const onCreate = () =>
    start(async () => {
      const res = await createRollCall();
      if (res?.error) {
        const text = t.message(res.error);
        setToast((prev) => ({ id: (prev?.id ?? 0) + 1, tone: "error", text }));
      }
    });

  return (
    <>
      <Button variant="primary" onClick={onCreate} disabled={pending}>
        <Plus aria-hidden />
        {t("attendance.overview.new")}
      </Button>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
