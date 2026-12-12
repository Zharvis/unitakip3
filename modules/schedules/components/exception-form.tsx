"use client";

import { useId, useMemo, useState } from "react";
import { Pencil, Plus, Save, Trash2 } from "lucide-react";
import type { ActionState } from "@/lib/action";
import type { ExceptionFields } from "@/modules/schedules/exception-times";
import { useI18n } from "@/lib/i18n/client";
import { dateToLocal } from "@/lib/time";
import { deleteException, editException } from "@/app/[lang]/(staff)/(schedules)/exceptions/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DateTimeField } from "@/components/date-time-inputs";
import { label } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Tip } from "@/components/ui/tooltip";

export type ExceptionFormProps = {
  /**
   * The Server Action that saves it. It gets the fields `starts_at`, `ends_at`, `location_id`,
   * `title` and `note` (read them with `fieldsFromForm` from modules/schedules/exceptions.ts) plus `hidden`.
   */
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  /** The locations to pick from, in display order. */
  locations: readonly { id: number; name: string }[];
  /** Prefilled values (times facility-local "YYYY-MM-DDTHH:mm"); anything missing starts empty (the location: the first one). */
  initial?: Partial<ExceptionFields>;
  /** Extra fields sent with the form, such as `{ student_id }` to add or `{ id }` to edit. */
  hidden?: Record<string, string | number>;
  /** The submit button: "add" (default) or "save". */
  submit?: "add" | "save";
  /** Shows a Cancel button that calls this; it never submits. */
  onCancel?: () => void;
  /** Called after each successful save, with its result. */
  onSuccess?: (state: NonNullable<ActionState>) => void;
  /** Fields before the form's own, such as the student to add it for. */
  lead?: React.ReactNode;
  /** Lay it out for a dialog: one field per row, Cancel and the submit button at the end. */
  inDialog?: boolean;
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
  lead,
  inDialog,
}: ExceptionFormProps) {
  const { t } = useI18n();
  const id = useId();
  // Lets the trigger show the location's name before the list has ever opened.
  const locationItems = useMemo(() => locations.map((l) => ({ value: String(l.id), label: l.name })), [locations]);
  return (
    <ActionForm
      action={action}
      onSuccess={onSuccess}
      className={inDialog ? "grid gap-3 sm:grid-cols-2" : "flex flex-wrap items-end gap-3"}
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {lead}
      {/* Two fields each (date and time), named by their own aria-labels: a group, not one Field. */}
      <div role="group" aria-labelledby={`${id}-from`} className={label}>
        <span id={`${id}-from`}>{t("common.from")}</span>
        <DateTimeField name="starts_at" required defaultValue={initial.startsAt} aria-label={t("common.from")} />
      </div>
      <div role="group" aria-labelledby={`${id}-to`} className={label}>
        <span id={`${id}-to`}>{t("common.to")}</span>
        <DateTimeField name="ends_at" required defaultValue={initial.endsAt} aria-label={t("common.to")} />
      </div>
      <Field>
        <FieldLabel>{t("common.location")}</FieldLabel>
        <Select name="location_id" required items={locationItems} defaultValue={locationItems.find((l) => l.value === String(initial.locationId))?.value ?? locationItems[0]?.value}>
          <SelectTrigger />
          <SelectContent>
            {locationItems.map((l) => (
              <SelectItem key={l.value} value={l.value}>
                {l.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel>{t("common.title")}</FieldLabel>
        <Input
          name="title"
          required
          defaultValue={initial.title}
          placeholder={t("students.exceptions.titlePlaceholder")}
          className={inDialog ? undefined : "w-36"}
        />
      </Field>
      <Field>
        <FieldLabel>{t("students.exceptions.note")}</FieldLabel>
        <Input name="note" defaultValue={initial.note ?? ""} placeholder={t("common.optional")} />
      </Field>
      <span className={inDialog ? "mt-1 flex justify-end gap-2 sm:col-span-2" : "flex gap-2"}>
        {onCancel && (
          <Button onClick={onCancel} variant={inDialog ? "ghost" : "secondary"}>
            {t("common.cancel")}
          </Button>
        )}
        <SubmitButton>
          {submit === "save" ? <Save aria-hidden /> : <Plus aria-hidden />}
          {t(submit === "save" ? "common.save" : "common.add")}
        </SubmitButton>
      </span>
    </ActionForm>
  );
}

/**
 * A listed Exception with Edit and Remove controls: shows `children` (the Exception as listed, such
 * as an ExceptionSummary) and, at the end of the row, Edit and Remove, until Edit opens the
 * exception form with its current values. Saving or cancelling closes the form again.
 */
export function EditableException({
  children,
  exception: e,
  locations,
}: {
  children: React.ReactNode;
  /** The Exception as read; its instants are ISO strings. */
  exception: { id: number; startsAt: string; endsAt: string; title: string; note: string | null; location: { id: number } };
  locations: ExceptionFormProps["locations"];
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div className="basis-full">
        <ExceptionForm
          action={editException}
          locations={locations}
          initial={{
            startsAt: dateToLocal(new Date(e.startsAt)),
            endsAt: dateToLocal(new Date(e.endsAt)),
            locationId: e.location.id,
            title: e.title,
            note: e.note,
          }}
          hidden={{ id: e.id }}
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
        <Tip label={t("students.exceptions.edit")}>
          <Button
            variant="ghostIcon"
            onClick={() => setEditing(true)}
            aria-label={t("students.exceptions.edit")}
          >
            <Pencil aria-hidden />
          </Button>
        </Tip>
        <ActionForm action={deleteException}>
          <input type="hidden" name="id" value={e.id} />
          <SubmitButton variant="dangerIcon" title={t("students.exceptions.remove")}>
            <Trash2 aria-hidden />
          </SubmitButton>
        </ActionForm>
      </span>
    </>
  );
}
