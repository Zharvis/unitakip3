"use client";

import { useCallback, useRef } from "react";
import {
  Dialog as DialogRoot,
  DialogClose,
  DialogContent as UiDialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { btn } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { swipeDismisses } from "@/lib/swipe";
import { Tip } from "@/components/ui/tooltip";

/** The house surface of a dialog: a sheet along the bottom edge of a phone, centred from `sm`. */
export const dialogSheet =
  "fixed inset-0 mx-0 mt-auto mb-0 h-fit w-full max-w-none rounded-t-[var(--radius-room)] bg-surface shadow-[var(--shadow-lift)] backdrop:bg-scrim sm:m-auto sm:w-[calc(100%-2rem)] sm:rounded-[var(--radius-room)]";

/**
 * A dialog's content, for a dialog with a layout of its own (otherwise use `Dialog`). `variant="sheet"`
 * is the house surface, without a size: add the `max-h-*`, `sm:max-w-*` and overflow it needs.
 * Focus starts on its `[data-autofocus]` control unless `initialFocus` says otherwise.
 */
export function DialogContent({
  variant,
  className,
  ref,
  initialFocus,
  ...props
}: React.ComponentProps<typeof UiDialogContent> & { variant?: "sheet" }) {
  const own = useRef<HTMLDivElement | null>(null);
  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      own.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  return (
    <UiDialogContent
      {...props}
      ref={setRef}
      initialFocus={initialFocus ?? (() => own.current?.querySelector<HTMLElement>("[data-autofocus]"))}
      className={cx(
        `${variant === "sheet" ? dialogSheet : ""} overscroll-contain p-0 text-ink backdrop:overflow-hidden backdrop:overscroll-contain`,
        className,
      )}
    />
  );
}

/** The close button of a dialog's header: an X, named "Close". */
export function DialogCloseIcon({ className, ...props }: React.ComponentProps<typeof DialogClose>) {
  const { t } = useI18n();
  return (
    <Tip label={t("common.close")}>
      <DialogClose
        aria-label={t("common.close")}
        {...props}
        className={cx(`${btn.ghostIcon} -me-1.5`, className)}
      >
        <X aria-hidden />
      </DialogClose>
    </Tip>
  );
}

/**
 * A modal dialog: render it while it is open (client-side, e.g. after a click) and it opens on
 * mount. The page behind is inert and focus stays inside. Escape, a tap on the backdrop and the
 * close button call `onClose`; on closing, focus goes back to what had it before. On a phone it is
 * a sheet along the bottom edge, within reach of the thumb; from `sm` it is centred.
 *
 * Initial focus: mark the control with `data-autofocus`; without one the first control gets it.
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
  const drag = useRef<{ y: number; at: number } | null>(null);

  // Touch only: mouse and pen users have the backdrop, Escape and the close button.
  const settle = (dialog: HTMLElement) => {
    dialog.style.translate = "";
    dialog.style.transition = "";
  };
  const swipe = swipeToClose
    ? {
        onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
          const dialog = e.currentTarget;
          drag.current =
            e.touches.length === 1 && dialog.scrollTop <= 0 ? { y: e.touches[0].clientY, at: e.timeStamp } : null;
        },
        onTouchMove: (e: React.TouchEvent<HTMLElement>) => {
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
        onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
          const start = drag.current;
          drag.current = null;
          settle(e.currentTarget);
          if (start && swipeDismisses({ dy: e.changedTouches[0].clientY - start.y, ms: e.timeStamp - start.at })) {
            onClose();
          }
        },
        onTouchCancel: (e: React.TouchEvent<HTMLElement>) => {
          drag.current = null;
          settle(e.currentTarget);
        },
      }
    : {};

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        variant="sheet"
        {...swipe}
        className={`${swipeToClose ? "transition-[translate] duration-200 ease-out motion-reduce:transition-none" : ""} max-h-[90dvh] overflow-y-auto sm:max-w-lg`}
      >
        <div className="flex flex-col gap-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
          <header className="flex items-center gap-2">
            <DialogTitle className="min-w-0 flex-1 text-base font-bold">{title}</DialogTitle>
            <DialogCloseIcon />
          </header>
          {children}
        </div>
      </DialogContent>
    </DialogRoot>
  );
}

export { DialogClose, DialogDescription, DialogRoot, DialogTitle, DialogTrigger };
