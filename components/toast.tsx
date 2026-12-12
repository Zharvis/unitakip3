"use client";

import { useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Undo2, X } from "lucide-react";
import { Toast as ToastCard, ToastAction, ToastClose, ToastRegion, ToastTitle, createToaster } from "@/components/ui/toast";
import { useI18n } from "@/lib/i18n/client";
import { Tip } from "@/components/ui/tooltip";

export type ToastState = {
  /** Changes on every new toast, so the timer restarts even when the text repeats. */
  id: number;
  tone: "ok" | "error";
  text: string;
  /** Offered as "Undo" while the toast is up. */
  onUndo?: () => void;
};

const SHOW_MS = 8000;

/**
 * One transient confirmation at the bottom of the screen, with an optional Undo. It stays while
 * hovered or focused and leaves on its own after 8s otherwise; Escape on it or its close button
 * dismisses it, and focus goes back to where it came from.
 *
 * The owner keeps the `toast` state and clears it in `onClose`. Screen readers hear the message
 * (and that there is an action) through ui-sdk's live region, not the card; the card sits in a
 * named region, where keyboard users can find it to undo or dismiss.
 */
export function Toast({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  const { t } = useI18n();
  const [toaster] = useState(() => createToaster());
  const live = useRef({ onClose, onUndo: toast?.onUndo });
  useEffect(() => {
    live.current = { onClose, onUndo: toast?.onUndo };
  });
  // The id of the toast the owner's state holds, while it is up: only its end is reported.
  const shown = useRef<number | null>(null);

  const id = toast?.id ?? null;
  const text = toast?.text;
  const tone = toast?.tone;
  const undoable = toast?.onUndo !== undefined;
  const undoLabel = t("admin.toast.undo");
  const actionsHint = t("admin.toast.actions");
  useEffect(() => {
    shown.current = null;
    toaster.dismiss();
    if (id === null) return;
    shown.current = id;
    toaster({
      id: String(id),
      title: text,
      type: tone === "ok" ? "success" : "error",
      priority: "polite",
      duration: SHOW_MS,
      action: undoable ? { label: undoLabel, onAction: () => live.current.onUndo?.() } : undefined,
      // A toast replaced by a newer one is dismissed too, and must not clear the newer one's state.
      onDismiss: () => {
        if (shown.current !== id) return;
        shown.current = null;
        live.current.onClose();
      },
    });
  }, [toaster, id, text, tone, undoable, undoLabel]);
  useEffect(
    () => () => {
      shown.current = null;
      toaster.dismiss();
    },
    [toaster],
  );

  return (
    <ToastRegion toaster={toaster} aria-label={t("admin.toast.region")} shortcut={null}>
      {(item) => (
        <ToastCard>
          {item.type === "success" ? (
            <CircleCheck aria-hidden className="size-4 shrink-0 text-ok" />
          ) : (
            <CircleAlert aria-hidden className="size-4 shrink-0 text-danger" />
          )}
          <ToastTitle>
            {item.title}
            {/* Announced with the message, so screen readers hear that the card has an action. */}
            {item.action && <span className="sr-only">{`. ${actionsHint}`}</span>}
          </ToastTitle>
          <ToastAction>
            <Undo2 aria-hidden className="rtl:-scale-x-100" />
            {undoLabel}
          </ToastAction>
          <Tip label={t("admin.toast.dismiss")}>
            <ToastClose aria-label={t("admin.toast.dismiss")}>
              <X aria-hidden />
            </ToastClose>
          </Tip>
        </ToastCard>
      )}
    </ToastRegion>
  );
}
