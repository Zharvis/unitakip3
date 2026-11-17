"use client";

import { useActionState, useEffect, useRef } from "react";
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
};

export function ActionForm({ action, children, className, resetOnSuccess, confirm }: Props) {
  const { t } = useI18n();
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (resetOnSuccess && state?.ok) ref.current?.reset();
  }, [state, resetOnSuccess]);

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
    </form>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  className = "",
  title,
}: {
  children: React.ReactNode;
  variant?: keyof typeof btn;
  className?: string;
  /** Tooltip and accessible name; required for icon-only buttons. */
  title?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} title={title} aria-label={title} className={`${btn[variant]} ${className}`}>
      {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : children}
    </button>
  );
}
