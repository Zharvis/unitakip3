"use client";

import { useActionState, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { callAction } from "@/lib/call-action";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/core";
import { Tip } from "@/components/ui/tooltip";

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
  /** Ask this question before submitting (for destructive actions); Cancel or Escape doesn't submit. */
  confirm?: string;
  /** The confirming button of that question. Defaults to "Confirm". */
  confirmLabel?: React.ReactNode;
  /** Called after each successful submit, with its result (such as a notice to show elsewhere). */
  onSuccess?: (state: NonNullable<ActionState>) => void;
  /** More errors that are about one field (see FIELD_ERRORS), by message key. */
  fields?: Partial<Record<MessageKey, string>>;
};

/**
 * The control a person sees for a named form element. A Select submits through a hidden textarea
 * next to its trigger: the trigger stands in for it.
 */
function visibleControl(field: HTMLElement) {
  if (field.getAttribute("aria-hidden") !== "true") return field;
  for (let el = field.previousElementSibling; el; el = el.previousElementSibling) {
    if (el instanceof HTMLElement && el.getAttribute("role") === "combobox") return el;
  }
  return null;
}

export function ActionForm({ action, children, className, resetOnSuccess, confirm, confirmLabel, onSuccess, fields }: Props) {
  const { t } = useI18n();
  // Whether the last submit succeeded. React resets a form after every action, also a failed one;
  // a failed one keeps what was entered instead, so it can be corrected.
  const keep = useRef(false);
  const [state, formAction] = useActionState(async (prev: ActionState, form: FormData) => {
    keep.current = true;
    // A call that gets no answer (offline) shows as the form's error instead of replacing the page.
    const next = await callAction(() => action(prev, form));
    keep.current = !next?.ok;
    return next;
  }, null);
  const ref = useRef<HTMLFormElement>(null);
  // The submit waiting for an answer to `confirm`, with the button that sent it.
  const [asking, setAsking] = useState<{ submitter: HTMLElement | null } | null>(null);
  const confirmed = useRef(false);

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
    const name = error ? fieldFor(error.key) : undefined;
    const named = name ? ref.current?.elements.namedItem(name) : null;
    if (!(named instanceof HTMLInputElement || named instanceof HTMLTextAreaElement || named instanceof HTMLSelectElement)) {
      return;
    }
    const field = visibleControl(named);
    if (!field) return;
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
    // `named` is the element whose value changes: for a Select, not the trigger marked above.
    const events = ["input", "change"] as const;
    for (const type of events) named.addEventListener(type, clear, { once: true });
    return () => {
      for (const type of events) named.removeEventListener(type, clear);
      clear();
    };
  }, [state, errorId]);

  return (
    <>
      <form
        ref={ref}
        action={formAction}
        className={className}
        onSubmit={(e) => {
          if (!confirm || confirmed.current) {
            confirmed.current = false;
            return;
          }
          e.preventDefault();
          setAsking({ submitter: (e.nativeEvent as SubmitEvent).submitter });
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
      {asking && (
        <ConfirmDialog
          title={confirm}
          confirmLabel={confirmLabel}
          onConfirm={() => {
            confirmed.current = true;
            // With the button that sent it, so its `name` and `value` are submitted again.
            ref.current?.requestSubmit(asking.submitter);
          }}
          onClose={() => setAsking(null)}
        />
      )}
    </>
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
  variant?: ButtonVariant;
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
    <Tip label={title}>
      <Button
        type="submit"
        variant={variant}
        name={name}
        value={value}
        disabled={pending || disabled}
        aria-label={title}
        className={className}
      >
        {pending ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden /> : children}
      </Button>
    </Tip>
  );
}
