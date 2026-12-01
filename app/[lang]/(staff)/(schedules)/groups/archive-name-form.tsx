"use client";

// The optional-name form shared by archiving the active plan, activating an Archived plan onto a
// non-empty active plan (naming the outgoing one) and renaming an Archived plan: one name field
// with its hint, Cancel and a submit button. The name rules (trimming, blank → unnamed, the
// maximum length in characters) live in modules/schedules/archive-name.ts and are checked on the
// server; the input has no `maxLength`, which counts UTF-16 units rather than characters.
import { useEffect, useId, useRef, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { btn, input, label as labelClass } from "@/components/ui";
import type { ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";

type Props = {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  /** The name field's form name. */
  name: string;
  label: string;
  hint: string;
  defaultValue?: string;
  /** Text above the field, e.g. what submitting does. */
  note?: React.ReactNode;
  /** The submit button's content (icon and label). */
  submit: React.ReactNode;
  onSuccess: () => void;
  onCancel: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
  /** Hidden fields sent with the name. */
  hidden?: Record<string, string>;
};

export function ArchiveNameForm({
  action,
  name,
  label,
  hint,
  defaultValue,
  note,
  submit,
  onSuccess,
  onCancel,
  inputRef,
  hidden,
}: Props) {
  const { t } = useI18n();
  const inputId = useId();
  const hintId = useId();

  return (
    <ActionForm
      action={action}
      onSuccess={onSuccess}
      fields={{ "errors.archiveNameTooLong": name }}
      className="flex flex-col gap-3"
    >
      {note && <p className="text-sm text-mute">{note}</p>}
      {Object.entries(hidden ?? {}).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <div className="flex flex-col gap-1">
        <label htmlFor={inputId} className={labelClass}>
          {label}
        </label>
        <input
          ref={inputRef}
          id={inputId}
          name={name}
          type="text"
          defaultValue={defaultValue}
          data-autofocus
          placeholder={t("groups.plan.archiveNamePlaceholder")}
          aria-describedby={hintId}
          enterKeyHint="done"
          className={input}
        />
        <p id={hintId} className="text-xs text-mute">
          {hint}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={onCancel} className={btn.ghost}>
          {t("common.cancel")}
        </button>
        <SubmitButton>{submit}</SubmitButton>
      </div>
    </ActionForm>
  );
}

/**
 * An inline disclosure for an `ArchiveNameForm` (as Rename and the Activate confirmation use):
 * its toggle button says whether the panel is open, the panel's name field takes focus when it
 * opens (also when opened with `show`), Escape closes it, and closing returns focus to the toggle.
 */
export function useInlineNamePanel() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => toggleRef.current?.focus());
  };

  return {
    open,
    show: () => setOpen(true),
    close,
    inputRef,
    toggleProps: {
      ref: toggleRef,
      type: "button" as const,
      "aria-expanded": open,
      "aria-controls": open ? panelId : undefined,
      onClick: () => setOpen((o) => !o),
    },
    panelProps: {
      id: panelId,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      },
      className: "basis-full rounded-[var(--radius-card)] bg-sunken p-3",
    },
  };
}
