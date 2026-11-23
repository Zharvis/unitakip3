"use client";

import { useState } from "react";
import { Pencil, Plus, Save } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DateTimeInput } from "@/components/date-time-inputs";
import { btn, input, label } from "@/components/ui";

/** What the form starts with. Times are facility-local "YYYY-MM-DDTHH:mm". */
export type ExceptionFormValues = {
  startsAt: string;
  endsAt: string;
  locationId: number;
  title: string;
  note: string | null;
};

export type ExceptionFormProps = {
  /**
   * The Server Action that saves it. It gets the fields `starts_at`, `ends_at`, `location_id`,
   * `title` and `note` (read them with `fieldsFromForm` from lib/exceptions.ts) plus `hidden`.
   */
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  /** The locations to pick from, in display order. */
  locations: readonly { id: number; name: string }[];
  /** Prefilled values; anything missing starts empty (the location: the first one). */
  initial?: Partial<ExceptionFormValues>;
  /** Extra fields sent with the form, such as `{ student_id }` to add or `{ id }` to edit. */
  hidden?: Record<string, string | number>;
  /** The submit button: "add" (default) or "save". */
  submit?: "add" | "save";
  /** Shows a Cancel button that calls this; it never submits. */
  onCancel?: () => void;
  /** Called after each successful save. */
  onSuccess?: () => void;
  /** Clear the fields after a successful save (for an add form that stays open). */
  resetOnSuccess?: boolean;
  /** Render the submit button as a secondary one, when the view already has a main action. */
  secondary?: boolean;
};

/**
 * The one exception form (from, to, location, title, note), for adding and editing an Exception
 * wherever staff do it. The Exceptions module checks what it sends.
 */
export function ExceptionForm({
  action,
  locations,
  initial = {},
  hidden = {},
  submit = "add",
  onCancel,
  onSuccess,
  resetOnSuccess,
  secondary,
}: ExceptionFormProps) {
  const { t } = useI18n();
  return (
    <ActionForm action={action} onSuccess={onSuccess} resetOnSuccess={resetOnSuccess} className="flex flex-wrap items-end gap-3">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label className={label}>
        {t("common.from")}
        <DateTimeInput name="starts_at" required defaultValue={initial.startsAt} className={input} aria-label={t("common.from")} />
      </label>
      <label className={label}>
        {t("common.to")}
        <DateTimeInput name="ends_at" required defaultValue={initial.endsAt} className={input} aria-label={t("common.to")} />
      </label>
      <label className={label}>
        {t("common.location")}
        <select name="location_id" required defaultValue={initial.locationId} className={input}>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        {t("common.title")}
        <input
          name="title"
          required
          defaultValue={initial.title}
          placeholder={t("students.exceptions.titlePlaceholder")}
          className={`${input} w-36`}
        />
      </label>
      <label className={label}>
        {t("students.exceptions.note")}
        <input name="note" defaultValue={initial.note ?? ""} placeholder={t("common.optional")} className={input} />
      </label>
      <span className="flex gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className={btn.secondary}>
            {t("common.cancel")}
          </button>
        )}
        <SubmitButton variant={secondary ? "secondary" : "primary"}>
          {submit === "save" ? <Save aria-hidden /> : <Plus aria-hidden />}
          {t(submit === "save" ? "common.save" : "common.add")}
        </SubmitButton>
      </span>
    </ActionForm>
  );
}

/**
 * A listed Exception with an Edit control: shows `children` (the Exception as listed) and, at the
 * end of the row, Edit and `controls` (such as Remove), until Edit opens the exception form with
 * its current values. Saving or cancelling closes the form again.
 */
export function EditableException({
  children,
  controls,
  action,
  locations,
  id,
  values,
}: {
  children: React.ReactNode;
  controls?: React.ReactNode;
  /** The edit Server Action; it gets the Exception's `id` with the form. */
  action: ExceptionFormProps["action"];
  locations: ExceptionFormProps["locations"];
  id: number;
  values: ExceptionFormValues;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div className="basis-full">
        <ExceptionForm
          action={action}
          locations={locations}
          initial={values}
          hidden={{ id }}
          submit="save"
          onCancel={() => setEditing(false)}
          onSuccess={() => setEditing(false)}
        />
      </div>
    );
  }
  return (
    <>
      {children}
      <span className="ms-auto flex items-center gap-1">
        <button
          type="button"
          onClick={() => setEditing(true)}
          title={t("students.exceptions.edit")}
          aria-label={t("students.exceptions.edit")}
          className={`${btn.ghost} !px-1.5`}
        >
          <Pencil aria-hidden />
        </button>
        {controls}
      </span>
    </>
  );
}
