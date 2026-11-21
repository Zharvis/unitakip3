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
 * One transient confirmation at the bottom of the screen (above the phone tab bar), with an
 * optional Undo. It stays while hovered or focused and leaves on its own after 8s otherwise.
 * The live region is always mounted, so screen readers announce each new message.
 */
export function Toast({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 sm:bottom-6"
    >
      {toast && <ToastCard key={toast.id} toast={toast} onClose={onClose} />}
    </div>
  );
}

function ToastCard({ toast, onClose }: { toast: ToastState; onClose: () => void }) {
  const { t } = useI18n();
  const [held, setHeld] = useState(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => close.current(), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [held]);

  const Icon = toast.tone === "ok" ? CircleCheck : CircleAlert;
  return (
    <div
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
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
            onClose();
          }}
          className={`${btn.ghost} ms-1 !text-pine`}
        >
          <Undo2 aria-hidden className="rtl:-scale-x-100" />
          {t("admin.toast.undo")}
        </button>
      )}
      <button type="button" onClick={onClose} title={t("admin.toast.dismiss")} aria-label={t("admin.toast.dismiss")} className={`${btn.ghost} !px-1.5`}>
        <X aria-hidden />
      </button>
    </div>
  );
}
