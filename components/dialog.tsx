"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { btn } from "@/components/ui";
import { swipeDismisses } from "@/lib/swipe";

/**
 * A modal dialog: render it while it is open (client-side, e.g. after a click) and it opens on
 * mount. A native modal <dialog>, so
 * the page behind is inert and focus stays inside. Escape, a tap on the backdrop and the close
 * button call `onClose`; on closing, focus goes back to what had it before. On a phone it is a
 * sheet along the bottom edge, within reach of the thumb; from `sm` it is centred.
 *
 * `swipeToClose`: a finger dragging the dialog down from its top (scrolled to the start) moves it
 * along and, past a distance or with a flick, calls `onClose`; otherwise it springs back.
 */
export function Dialog({
  title,
  onClose,
  swipeToClose = false,
  children,
}: {
  title: React.ReactNode;
  onClose: () => void;
  swipeToClose?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const selfClosed = useRef(false);
  const titleId = useId();
  const drag = useRef<{ y: number; at: number } | null>(null);

  // Touch only: mouse and pen users have the backdrop, Escape and the close button.
  const settle = (dialog: HTMLDialogElement) => {
    dialog.style.translate = "";
    dialog.style.transition = "";
  };
  const swipe = swipeToClose
    ? {
        onTouchStart: (e: React.TouchEvent<HTMLDialogElement>) => {
          const dialog = e.currentTarget;
          drag.current =
            e.touches.length === 1 && dialog.scrollTop <= 0 ? { y: e.touches[0].clientY, at: e.timeStamp } : null;
        },
        onTouchMove: (e: React.TouchEvent<HTMLDialogElement>) => {
          const dialog = e.currentTarget;
          if (!drag.current) return;
          // Scrolling the content took over: it isn't a swipe any more.
          if (dialog.scrollTop > 0) {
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
          if (start && swipeDismisses({ dy: e.changedTouches[0].clientY - start.y, ms: e.timeStamp - start.at })) {
            onClose();
          }
        },
        onTouchCancel: (e: React.TouchEvent<HTMLDialogElement>) => {
          drag.current = null;
          settle(e.currentTarget);
        },
      }
    : {};

  useEffect(() => {
    const dialog = ref.current;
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

  // In <body>, so no live region or dimmed panel it is opened from wraps it.
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Escape: let the parent close it, so its state stays the one source of truth.
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // A close the cancel above didn't stop (Android back, a repeated Esc without user activation)
      // leaves it shut while still mounted: report it so the parent's state follows. Skip the
      // effect's own close() (Strict Mode re-runs it), whenever its event arrives.
      onClose={(e) => {
        if (selfClosed.current) selfClosed.current = false;
        else if (!e.currentTarget.open) onClose();
      }}
      // The content fills the dialog box, so a click on the dialog itself is one on the backdrop.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      {...swipe}
      className={`${swipeToClose ? "transition-[translate] duration-200 ease-out motion-reduce:transition-none" : ""} mx-0 mt-auto mb-0 max-h-[90dvh] w-full max-w-none overflow-y-auto overscroll-contain backdrop:overflow-hidden backdrop:overscroll-contain rounded-t-[var(--radius-room)] bg-surface p-0 text-ink shadow-[var(--shadow-lift)] backdrop:bg-scrim sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-lg sm:rounded-[var(--radius-room)]`}
    >
      <div className="flex flex-col gap-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
        <header className="flex items-center gap-2">
          <h2 id={titleId} className="min-w-0 flex-1 text-base font-bold">
            {title}
          </h2>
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
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
