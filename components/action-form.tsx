"use client";

import { useActionState, useEffect, useEffectEvent, useId, useRef } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/core";

/**
 * Server errors that are about one field, with that field's name. The field is marked invalid,
 * described by the error and focused, so a screen reader reads the error with it. A form without
 * a field of that name ignores the entry.
 */
const FIELD_ERRORS: Partial<Record<MessageKey, string>> = {
  "errors.nameRequired": "name",
  "errors.titleRequired": "title",
  "errors.reasonTooLong": "reason",
};

type Props = {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  className?: string;
  /** Clear inputs after a successful submit (for "add" forms). */
  resetOnSuccess?: boolean;
  /** Ask for confirmation before submitting (for destructive actions). */
  confirm?: string;
  /** Called after each successful submit, with its result (such as a notice to show elsewhere). */
  onSuccess?: (state: NonNullable<ActionState>) => void;
  /** More errors that are about one field (see FIELD_ERRORS), by message key. */
  fields?: Partial<Record<MessageKey, string>>;
};

export function ActionForm({ action, children, className, resetOnSuccess, confirm, onSuccess, fields }: Props) {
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

  const succeeded = useEffectEvent((done: NonNullable<ActionState>) => {
    if (resetOnSuccess) ref.current?.reset();
    onSuccess?.(done);
  });
  useEffect(() => {
    if (state?.ok) succeeded(state);
  }, [state]);

  const errorId = useId();
  const fieldFor = useEffectEvent((key: MessageKey) => fields?.[key] ?? FIELD_ERRORS[key]);
  // Ties an error about one field to that field until the field changes or the form is sent again.
  useEffect(() => {
    const error = state?.error;
    const name = error && "key" in error ? fieldFor(error.key) : undefined;
    const field = name ? ref.current?.elements.namedItem(name) : null;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) {
      return;
    }
    const invalid = field.getAttribute("aria-invalid");
    const describedBy = field.getAttribute("aria-describedby");
    const restore = (attr: string, value: string | null) =>
      value === null ? field.removeAttribute(attr) : field.setAttribute(attr, value);
    const clear = () => {
      restore("aria-invalid", invalid);
      restore("aria-describedby", describedBy);
    };
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", describedBy ? `${describedBy} ${errorId}` : errorId);
    field.focus();
    field.addEventListener("input", clear, { once: true });
    return () => {
      field.removeEventListener("input", clear);
      clear();
    };
  }, [state, errorId]);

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
        <p id={errorId} role="alert" className="col-span-full basis-full text-sm text-danger">
          {t.message(state.error)}
        </p>
      )}
      {state?.notice && (
        <p role="status" className="col-span-full basis-full text-sm text-ok">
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
