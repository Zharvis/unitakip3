"use client";

import { useActionState, useEffect, useEffectEvent, useRef } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";

type Props = {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  className?: string;
  /** Clear inputs after a successful submit (for "add" forms). */
  resetOnSuccess?: boolean;
  /** Ask for confirmation before submitting (for destructive actions). */
  confirm?: string;
  /** Called after each successful submit. */
  onSuccess?: () => void;
};

export function ActionForm({ action, children, className, resetOnSuccess, confirm, onSuccess }: Props) {
  const { t } = useI18n();
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);

  const succeeded = useEffectEvent(() => {
    if (resetOnSuccess) ref.current?.reset();
    onSuccess?.();
  });
  useEffect(() => {
    if (state?.ok) succeeded();
  }, [state]);

  return (
    <form
      ref={ref}
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      {state?.error && (
        <p role="alert" className="basis-full text-sm text-red-600 dark:text-red-400">
          {t.message(state.error)}
        </p>
      )}
      {state?.notice && (
        <p role="status" className="basis-full text-sm text-emerald-700 dark:text-emerald-400">
          {t.message(state.notice)}
        </p>
      )}
    </form>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  className = "",
  title,
  disabled,
  name,
  value,
}: {
  children: React.ReactNode;
  variant?: keyof typeof btn;
  className?: string;
  /** Tooltip and accessible name; required for icon-only buttons. */
  title?: string;
  disabled?: boolean;
  /** Sent with the form when this button submits it, to tell several submit buttons apart. */
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending || disabled} title={title} aria-label={title} className={`${btn[variant]} ${className}`}>
      {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : children}
    </button>
  );
}
