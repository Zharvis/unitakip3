"use client";

import { useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Undo2, X } from "lucide-react";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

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
 * One transient confirmation at the bottom of the screen, with an
 * optional Undo. It stays while hovered or focused and leaves on its own after 8s otherwise.
 *
 * Screen readers hear the message (and that there is an action) through a live region that is
 * always mounted, not the card, so the buttons' names aren't read along with it. The card sits in
 * a named region, where keyboard users can find it to undo or dismiss.
 */
export function Toast({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <div role="status" className="sr-only">
        {/* Keyed, so a repeated message is a new node and announced again. */}
        {toast && (
          <span key={toast.id}>
            {toast.text}
            {toast.onUndo && `. ${t("admin.toast.actions")}`}
          </span>
        )}
      </div>
      <div
        role="region"
        aria-label={t("admin.toast.region")}
        className="pointer-events-none fixed inset-x-0 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 print:hidden"
      >
        {toast && <ToastCard key={toast.id} toast={toast} onClose={onClose} />}
      </div>
    </>
  );
}

function ToastCard({ toast, onClose }: { toast: ToastState; onClose: () => void }) {
  const { t } = useI18n();
  const [held, setHeld] = useState(false);
  const close = useRef(onClose);
  // Where focus was before it moved into the card; it goes back there when the card is dismissed.
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => close.current(), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [held]);

  // Called from inside the card, so focus is in it: without a place to go back to it would drop
  // to <body> when the card unmounts.
  const dismiss = () => {
    const back = returnTo.current;
    if (back?.isConnected) back.focus();
    onClose();
  };

  const Icon = toast.tone === "ok" ? CircleCheck : CircleAlert;
  return (
    <div
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={(e) => {
        setHeld(true);
        const from = e.relatedTarget;
        if (from instanceof HTMLElement && !e.currentTarget.contains(from)) returnTo.current = from;
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") dismiss();
      }}
      className="pointer-events-auto flex max-w-xl min-w-0 items-center gap-2 rounded-[var(--radius-notice)] bg-surface py-1.5 ps-4 pe-1.5 text-sm font-semibold text-ink shadow-[var(--shadow-lift)] transition-[opacity,translate] duration-200 ease-out starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0"
    >
      <Icon aria-hidden className={`size-4 shrink-0 ${toast.tone === "ok" ? "text-ok" : "text-danger"}`} />
      <span className="min-w-0 py-1">{toast.text}</span>
      {toast.onUndo && (
        <button
          type="button"
          onClick={() => {
            toast.onUndo?.();
            dismiss();
          }}
          className={`${btn.ghost} ms-1 !text-pine`}
        >
          <Undo2 aria-hidden className="rtl:-scale-x-100" />
          {t("admin.toast.undo")}
        </button>
      )}
      <button type="button" onClick={dismiss} title={t("admin.toast.dismiss")} aria-label={t("admin.toast.dismiss")} className={`${btn.ghost} !px-1.5`}>
        <X aria-hidden />
      </button>
    </div>
  );
}
