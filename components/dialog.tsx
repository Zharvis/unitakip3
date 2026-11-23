"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";

/**
 * A modal dialog: render it while it is open (client-side, e.g. after a click) and it opens on
 * mount. A native modal <dialog>, so
 * the page behind is inert and focus stays inside. Escape, a tap on the backdrop and the close
 * button call `onClose`; on closing, focus goes back to what had it before. On a phone it is a
 * sheet along the bottom edge, within reach of the thumb; from `sm` it is centred.
 */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return () => {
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
      // The content fills the dialog box, so a click on the dialog itself is one on the backdrop.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="mx-0 mt-auto mb-0 max-h-[90dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-[var(--radius-room)] bg-surface p-0 text-ink shadow-[var(--shadow-lift)] backdrop:bg-scrim sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-lg sm:rounded-[var(--radius-room)]"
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
            className="-me-2 grid size-10 shrink-0 cursor-pointer place-items-center rounded-full text-mute transition-colors hover:bg-sunken hover:text-ink [&_svg]:size-5"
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
