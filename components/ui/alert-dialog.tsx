"use client";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent as UiAlertDialogContent,
  AlertDialogDescription as UiAlertDialogDescription,
  AlertDialogTitle as UiAlertDialogTitle,
  AlertDialogTrigger,
} from "@ui-sdk/react/alert-dialog";
import { useI18n } from "@/lib/i18n/client";
import { btn } from "@/components/ui";
import type { ButtonVariant } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { dialogSheet } from "@/components/ui/dialog";

/** A question that needs an answer, on the house dialog surface. Its answers are `AlertDialogClose` parts, the least destructive first. */
export function AlertDialogContent({ className, ...props }: React.ComponentProps<typeof UiAlertDialogContent>) {
  return (
    <UiAlertDialogContent
      {...props}
      className={cx(
        `${dialogSheet} flex max-h-[90dvh] flex-col gap-4 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink backdrop:overflow-hidden backdrop:overscroll-contain sm:max-w-md sm:p-5`,
        className,
      )}
    />
  );
}

export function AlertDialogTitle({ className, ...props }: React.ComponentProps<typeof UiAlertDialogTitle>) {
  return <UiAlertDialogTitle {...props} className={cx("text-base font-bold", className)} />;
}

export function AlertDialogDescription({ className, ...props }: React.ComponentProps<typeof UiAlertDialogDescription>) {
  return <UiAlertDialogDescription {...props} className={cx("text-sm text-ink", className)} />;
}

/**
 * Asks before an action, in place of the browser's own confirm box: render it while the question is open
 * (client-side, after a click). Cancel has the focus; Escape and Cancel only call `onClose`, the
 * confirming button calls `onConfirm` first. On closing, focus goes back to what had it before.
 * It renders in <body>, so it may be used from inside a form.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel,
  variant = "primary",
  onConfirm,
  onClose,
}: {
  /** The question. */
  title: React.ReactNode;
  /** What agreeing does, when the question doesn't say it all. */
  description?: React.ReactNode;
  /** Defaults to "Confirm". */
  confirmLabel?: React.ReactNode;
  /** Defaults to "Cancel". */
  cancelLabel?: React.ReactNode;
  /** The look of the confirming button, such as `danger` for a delete. */
  variant?: ButtonVariant;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <AlertDialog
      open
      // A dialog's content may not sit inside a <form>: its buttons would belong to that form.
      container={typeof document === "undefined" ? undefined : document.body}
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.returnValue === "confirm") onConfirm();
        onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        <div className="flex justify-end gap-2">
          <AlertDialogClose className={btn.ghost}>{cancelLabel ?? t("common.cancel")}</AlertDialogClose>
          <AlertDialogClose value="confirm" className={btn[variant]}>
            {confirmLabel ?? t("common.confirm")}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export { AlertDialog, AlertDialogClose, AlertDialogTrigger };
