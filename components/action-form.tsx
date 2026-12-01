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
  // Whether the last submit succeeded. React resets a form after every action, also a failed one;
  // a failed one keeps what was entered instead, so it can be corrected.
  const keep = useRef(false);
  const [state, formAction] = useActionState(async (prev: ActionState, form: FormData) => {
    keep.current = true;
    const next = await action(prev, form);
    keep.current = !next?.ok;
    return next;
  }, null);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    // Capture runs before the fields' own reset listeners, which skip a cancelled reset.
    const onReset = (e: Event) => {
      if (keep.current) e.preventDefault();
    };
    form.addEventListener("reset", onReset, { capture: true });
    return () => form.removeEventListener("reset", onReset, { capture: true });
  }, []);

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
        <p role="alert" className="basis-full text-sm text-danger">
          {t.message(state.error)}
        </p>
      )}
      {state?.notice && (
        <p role="status" className="basis-full text-sm text-ok">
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
      {pending ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden /> : children}
    </button>
  );
}
