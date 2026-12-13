"use client";

import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { usePageAction } from "@/components/page-actions";
import { Toast, type ToastState } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import { startDraft } from "./actions";

/** Starts an empty draft and opens it; on a phone the floating button does it instead (the main action when no draft is open). */
export function StartRoundButton() {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const [toast, setToast] = useState<ToastState | null>(null);

  const onStart = () => {
    // The floating button stays pressable while this runs: one draft per press.
    if (pending) return;
    start(async () => {
      const res = await startDraft(null, new FormData());
      if (res?.error) {
        const text = t.message(res.error);
        setToast((prev) => ({ id: (prev?.id ?? 0) + 1, tone: "error", text }));
      }
    });
  };
  usePageAction({ key: "round", label: t("duties.active.startNewRound"), icon: <Plus />, order: 0, run: onStart });

  return (
    <>
      <Button variant="primary" className="max-md:hidden" disabled={pending} onClick={onStart}>
        <Plus aria-hidden />
        {t("duties.active.startNewRound")}
      </Button>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
