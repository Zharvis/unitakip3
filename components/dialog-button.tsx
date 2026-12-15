"use client";

import { createContext, use, useState } from "react";
import type { ActionState } from "@/lib/action";
import type { Message } from "@/lib/i18n/core";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { usePageAction } from "@/components/page-actions";

// Creating something starts from a button that opens a dialog (docs/CONTEXT.md, "UI conventions"):
// no create form is open on a page. Cancel, Escape or a click outside discards what was typed; a
// successful save closes the dialog and leaves the user where they were, with the save's notice
// (if any) next to the button.

/** Closes the DialogButton the caller sits in, showing `notice` next to its button. */
const CloseDialog = createContext<((notice?: Message) => void) | null>(null);

export function useCloseDialog() {
  const close = use(CloseDialog);
  if (!close) throw new Error("useCloseDialog() outside a DialogButton");
  return close;
}

/**
 * A button that opens a dialog holding `children` (usually a DialogForm). The dialog's content
 * mounts on opening, so every opening starts from its defaults; `onOpen` runs just before.
 *
 * `pageAction` offers the opening as a page action (the phone's floating button) and hides the
 * button itself below `md`. `defaultOpen` starts with the dialog open, for a page reached to add
 * something (`/exceptions?add=1`).
 */
export function DialogButton({
  label,
  icon,
  title,
  variant = "primary",
  disabled,
  onOpen,
  pageAction,
  defaultOpen = false,
  children,
}: {
  label: React.ReactNode;
  icon?: React.ReactNode;
  /** The dialog's heading. */
  title: React.ReactNode;
  variant?: ButtonVariant;
  disabled?: boolean;
  onOpen?: () => void;
  /** Also a page action: `order` as in `usePageAction`, `label` the button's own when that is text. */
  pageAction?: { key: string; icon: React.ReactNode; order: number; label?: string };
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const [notice, setNotice] = useState<Message | null>(null);

  const close = (next?: Message) => {
    setOpen(false);
    setNotice(next ?? null);
  };

  const opener = () => {
    onOpen?.();
    setNotice(null);
    setOpen(true);
  };
  const actionLabel = pageAction?.label ?? (typeof label === "string" ? label : undefined);
  usePageAction(
    pageAction && actionLabel !== undefined && !disabled
      ? { key: pageAction.key, label: actionLabel, icon: pageAction.icon, order: pageAction.order, run: opener }
      : null,
  );

  return (
    <>
      <Button variant={variant} disabled={disabled} className={pageAction ? "max-md:hidden" : undefined} onClick={opener}>
        {icon}
        {label}
      </Button>
      <span role="status" className="text-sm text-ok empty:hidden">
        {notice && t.message(notice)}
      </span>
      {open && (
        <Dialog title={title} onClose={() => close()}>
          <CloseDialog value={close}>{children}</CloseDialog>
        </Dialog>
      )}
    </>
  );
}

/** The form of a DialogButton: `children` are its fields, then Cancel and the submit button. */
export function DialogForm({
  action,
  submit,
  submitDisabled,
  children,
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  /** The submit button's content. */
  submit: React.ReactNode;
  submitDisabled?: boolean;
  children: React.ReactNode;
}) {
  const close = useCloseDialog();
  return (
    <ActionForm action={action} onSuccess={(s) => close(s.notice)} className="flex flex-col gap-3">
      {children}
      <DialogActions onCancel={() => close()}>
        <SubmitButton disabled={submitDisabled}>{submit}</SubmitButton>
      </DialogActions>
    </ActionForm>
  );
}

/** A dialog form's last row: Cancel, then the submit button (`children`). */
export function DialogActions({ onCancel, children }: { onCancel: () => void; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="mt-1 flex justify-end gap-2">
      <Button variant="ghost" onClick={onCancel}>
        {t("common.cancel")}
      </Button>
      {children}
    </div>
  );
}
