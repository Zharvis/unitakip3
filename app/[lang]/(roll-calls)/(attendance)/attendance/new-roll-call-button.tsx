"use client";

import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { Toast, type ToastState } from "@/components/toast";
import { btn } from "@/components/ui";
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
      <button type="button" onClick={onCreate} disabled={pending} className={btn.primary}>
        <Plus aria-hidden />
        {t("attendance.overview.new")}
      </button>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
