"use client";

import { useState, useTransition } from "react";
import { Copy, Plus } from "lucide-react";
import { usePageAction } from "@/components/page-actions";
import { Toast, type ToastState } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";
import { startDraft } from "./actions";

/** Starts a draft (a copy of the given plan, when one is given) and opens it; a failure shows as a toast. */
function useStartRound() {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const [toast, setToast] = useState<ToastState | null>(null);

  const onStart = (copyFromPlanId?: number) => {
    // The floating button stays pressable while this runs: one draft per press.
    if (pending) return;
    start(async () => {
      const form = new FormData();
      if (copyFromPlanId !== undefined) form.set("copyFromPlanId", String(copyFromPlanId));
      const res = await callAction(() => startDraft(null, form));
      if (res?.error) {
        const text = t.message(res.error);
        setToast((prev) => ({ id: (prev?.id ?? 0) + 1, tone: "error", text }));
      }
    });
  };
  return { pending, onStart, toast, clearToast: () => setToast(null) };
}

/** Starts an empty draft and opens it, from the page's own button (hidden on a phone). */
export function StartRoundButton() {
  const { t } = useI18n();
  const { pending, onStart, toast, clearToast } = useStartRound();
  return (
    <>
      <Button variant="primary" className="max-md:hidden" disabled={pending} onClick={() => onStart()}>
        <Plus aria-hidden />
        {t("duties.active.startNewRound")}
      </Button>
      <Toast toast={toast} onClose={clearToast} />
    </>
  );
}

/**
 * The phone's floating button for the same: the main action when no draft is open, then Copy
 * active plan when there is one (`copyFromPlanId`). It sits outside the card holding the page's
 * own buttons (hidden on a phone), so a failure's toast shows.
 */
export function StartRoundPageAction({ copyFromPlanId }: { copyFromPlanId?: number }) {
  const { t } = useI18n();
  const { onStart, toast, clearToast } = useStartRound();
  usePageAction({ key: "round", label: t("duties.active.startNewRound"), icon: <Plus />, order: 0, run: () => onStart() });
  usePageAction(
    copyFromPlanId === undefined
      ? null
      : { key: "copy", label: t("duties.active.copyActive"), icon: <Copy />, order: 0.5, run: () => onStart(copyFromPlanId) },
  );
  return <Toast toast={toast} onClose={clearToast} />;
}
