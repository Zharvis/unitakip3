"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { swipeDismisses } from "@/lib/swipe";

/**
 * Reusable fly-in side drawer for Duties panels (Coverage, Fairness, Current Round preview).
 *
 * - On phones (`< sm`): bottom sheet with a drag handle and swipe-to-close (`swipeDismisses`).
 * - From `sm`: end-aligned full-height side panel over `bg-scrim` with Escape, backdrop click,
 *   close button, and focus restoration via native modal `<dialog>`.
 * - Exposes `headerActions` so downstream panels (#151, #152) can place a Pin toggle cleanly.
 */
export function DutiesDrawer({
  title,
  subtitle,
  headerActions,
  maxWidthClassName = "sm:max-w-md",
  onClose,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  maxWidthClassName?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const selfClosed = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const drag = useRef<{ y: number; at: number } | null>(null);

  const settle = (dialog: HTMLDialogElement) => {
    dialog.style.translate = "";
    dialog.style.transition = "";
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return () => {
      // Marked, so the close event this fires (now or a task later) isn't taken for the user's.
      selfClosed.current = true;
      dialog.close();
      opener?.focus();
    };
  }, []);

  const canSwipeDown = () => {
    const body = bodyRef.current;
    return !body || body.scrollTop <= 0;
  };

  const swipe = {
    onTouchStart: (e: React.TouchEvent<HTMLDialogElement>) => {
      // Only handle vertical bottom-sheet drag on narrow viewports (< sm: 640px).
      if (window.matchMedia("(width >= 40rem)").matches) return;
      drag.current =
        e.touches.length === 1 && canSwipeDown()
          ? { y: e.touches[0].clientY, at: e.timeStamp }
          : null;
    },
    onTouchMove: (e: React.TouchEvent<HTMLDialogElement>) => {
      const dialog = e.currentTarget;
      if (!drag.current) return;
      if (!canSwipeDown()) {
        drag.current = null;
        return settle(dialog);
      }
      const dy = e.touches[0].clientY - drag.current.y;
      dialog.style.transition = "none";
      dialog.style.translate = dy > 0 ? `0 ${dy}px` : "";
    },
    onTouchEnd: (e: React.TouchEvent<HTMLDialogElement>) => {
      const start = drag.current;
      drag.current = null;
      settle(e.currentTarget);
      if (
        start &&
        swipeDismisses({ dy: e.changedTouches[0].clientY - start.y, ms: e.timeStamp - start.at })
      ) {
        onClose();
      }
    },
    onTouchCancel: (e: React.TouchEvent<HTMLDialogElement>) => {
      drag.current = null;
      settle(e.currentTarget);
    },
  };

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // A close the cancel above didn't stop (Android back, a repeated Esc without user activation).
      // Skips the effect's own close() (Strict Mode re-runs it), whenever its event arrives.
      onClose={(e) => {
        if (selfClosed.current) selfClosed.current = false;
        else if (!e.currentTarget.open) onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      {...swipe}
      className={`mx-0 mt-auto mb-0 flex max-h-[88dvh] w-full max-w-none flex-col overflow-hidden overscroll-contain backdrop:overflow-hidden backdrop:overscroll-contain rounded-t-[var(--radius-room)] bg-surface p-0 text-ink shadow-[var(--shadow-lift)] transition-[translate] duration-200 ease-out backdrop:bg-scrim motion-reduce:transition-none sm:my-0 sm:ms-auto sm:me-0 sm:h-dvh sm:max-h-none sm:rounded-none sm:rounded-s-[var(--radius-room)] ${maxWidthClassName}`}
    >
      {/* Mobile swipe handle */}
      <div className="flex justify-center pt-2 pb-1 sm:hidden" aria-hidden>
        <span className="h-1 w-9 rounded-full bg-line-strong" />
      </div>

      <header className="flex shrink-0 items-start gap-2 border-b border-line px-4 py-3 sm:px-5 sm:py-4">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-base font-bold text-ink-strong">
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-mute">{subtitle}</p>}
        </div>
        {headerActions}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          title={t("common.close")}
          className={`${btn.ghostIcon} -me-1.5`}
        >
          <X aria-hidden />
        </button>
      </header>

      <div
        ref={bodyRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-4"
      >
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
