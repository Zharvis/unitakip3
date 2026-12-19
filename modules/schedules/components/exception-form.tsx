"use client";

import { startTransition, useId, useMemo, useState, useTransition } from "react";
import { Pencil, Plus, Save, Trash2 } from "lucide-react";
import type { ActionState } from "@/lib/action";
import {
  defaultExceptionTimes,
  EXCEPTION_PRESETS,
  exceptionPresetTimes,
  type ExceptionFields,
  type RemovedException,
  type ExceptionPreset,
} from "@/modules/schedules/exception-times";
import type { MessageKey } from "@/lib/i18n/core";
import { useI18n } from "@/lib/i18n/client";
import { dateToLocal } from "@/lib/time";
import { deleteException, editException, restoreException } from "@/app/[lang]/(staff)/(schedules)/exceptions/actions";
import { callAction } from "@/lib/call-action";
import { useToast } from "@/components/toast-host";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DateTimeField } from "@/components/date-time-inputs";
import { label } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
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
  /** Prefilled values (times facility-local "YYYY-MM-DDTHH:mm"); anything missing starts empty, the location too. */
  initial?: Partial<ExceptionFields>;
  /**
   * Where the preset chips count from (facility-local "YYYY-MM-DDTHH:mm"): by default the prefilled
   * start, else the moment the form opens, rounded down to the quarter hour.
   */
  presetsFrom?: string;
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
};

const PRESET_LABELS: Record<ExceptionPreset, MessageKey> = {
  restOfDay: "students.exceptions.presetRestOfDay",
  until22: "students.exceptions.presetUntil22",
  weekend: "students.exceptions.presetWeekend",
};

const presetChip =
  "rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink shadow-[var(--shadow-card)] hover:bg-surface-hover";

/**
 * The one exception form (from, to, location, title, note), laid out for the one Exception dialog,
 * for adding and editing an Exception wherever staff do it. Preset chips fill both times in one tap;
 * the location starts empty unless given and must be picked. The Exceptions module checks what it sends.
 */
export function ExceptionForm({
  action,
  locations,
  initial = {},
  presetsFrom,
  hidden = {},
  submit = "add",
  onCancel,
  onSuccess,
  lead,
}: ExceptionFormProps) {
  const { t } = useI18n();
  const id = useId();
  // Lets the trigger show the location's name before the list has ever opened.
  const locationItems = useMemo(() => locations.map((l) => ({ value: String(l.id), label: l.name })), [locations]);
  const [anchor] = useState(() => presetsFrom ?? initial.startsAt ?? defaultExceptionTimes(new Date()).startsAt);
  const presets = EXCEPTION_PRESETS.flatMap((preset) => {
    const times = exceptionPresetTimes(preset, anchor);
    return times ? [{ preset, times }] : [];
  });
  // The date and time fields keep their own values; a preset remounts them with its times.
  const [times, setTimes] = useState({ startsAt: initial.startsAt, endsAt: initial.endsAt, round: 0 });
  return (
    <ActionForm action={action} onSuccess={onSuccess} className="grid gap-3 sm:grid-cols-2">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {lead}
      <div role="group" aria-label={t("students.exceptions.presets")} className="flex flex-wrap gap-1.5 sm:col-span-2">
        {presets.map(({ preset, times: next }) => (
          <Button key={preset} className={presetChip} onClick={() => setTimes((p) => ({ ...next, round: p.round + 1 }))}>
            {t(PRESET_LABELS[preset])}
          </Button>
        ))}
      </div>
      {/* Two fields each (date and time), named by their own aria-labels: a group, not one Field. */}
      <div role="group" aria-labelledby={`${id}-from`} className={label}>
        <span id={`${id}-from`}>{t("common.from")}</span>
        <DateTimeField key={times.round} name="starts_at" required defaultValue={times.startsAt} aria-label={t("common.from")} />
      </div>
      <div role="group" aria-labelledby={`${id}-to`} className={label}>
        <span id={`${id}-to`}>{t("common.to")}</span>
        <DateTimeField key={times.round} name="ends_at" required defaultValue={times.endsAt} aria-label={t("common.to")} />
      </div>
      <Field>
        <FieldLabel>{t("common.location")}</FieldLabel>
        <Select
          name="location_id"
          required
          items={locationItems}
          placeholder={t("common.pickLocation")}
          defaultValue={locationItems.find((l) => l.value === String(initial.locationId))?.value}
        >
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
        <Input name="title" required defaultValue={initial.title} placeholder={t("students.exceptions.titlePlaceholder")} />
      </Field>
      <Field className="sm:col-span-2">
        <FieldLabel>{t("students.exceptions.note")}</FieldLabel>
        <Input name="note" defaultValue={initial.note ?? ""} placeholder={t("common.optional")} />
      </Field>
      <span className="mt-1 flex justify-end gap-2 sm:col-span-2">
        {onCancel && (
          <Button onClick={onCancel} variant="ghost">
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
 * as an ExceptionSummary) and, at the end of the row, Edit and Remove. Edit opens the one Exception
 * dialog with its current values; saving or cancelling closes it again. Remove acts at once, with no
 * question: the toast that follows (in the ToastHost around the list) offers Undo, which puts it back unchanged.
 */
export function EditableException({
  children,
  exception: e,
  locations,
}: {
  children: React.ReactNode;
  /** The Exception as read; its instants are ISO strings. */
  exception: Omit<RemovedException, "locationId"> & { id: number; location: { id: number } };
  locations: ExceptionFormProps["locations"];
}) {
  const { t } = useI18n();
  const say = useToast();
  const [editing, setEditing] = useState(false);
  const [removing, startRemoving] = useTransition();
  const remove = () =>
    startRemoving(async () => {
      const { studentId, startsAt, endsAt, title, note } = e;
      const removed: RemovedException = { studentId, startsAt, endsAt, locationId: e.location.id, title, note };
      const res = await callAction(() => deleteException(e.id));
      if (res?.error) return say("error", t.message(res.error));
      // The row is gone by the time Undo is pressed: the toast's host and React's own transition outlive it.
      say("ok", t("students.exceptions.removed", { title: e.title }), () =>
        startTransition(async () => {
          const back = await callAction(() => restoreException(removed));
          if (back?.error) say("error", t.message(back.error));
          else say("ok", t("admin.toast.undone"));
        }),
      );
    });
  return (
    <>
      {children}
      <span className="ms-auto flex items-center gap-1">
        <Tip label={t("students.exceptions.edit")}>
          <Button variant="ghostIcon" onClick={() => setEditing(true)} aria-label={t("students.exceptions.edit")}>
            <Pencil aria-hidden />
          </Button>
        </Tip>
        <Tip label={t("students.exceptions.remove")}>
          <Button variant="dangerIcon" onClick={remove} disabled={removing} aria-label={t("students.exceptions.remove")}>
            <Trash2 aria-hidden />
          </Button>
        </Tip>
      </span>
      {editing && (
        <Dialog title={t("students.exceptions.edit")} onClose={() => setEditing(false)}>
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
            // Presets count from now, not from when the Exception starts.
            presetsFrom={defaultExceptionTimes(new Date()).startsAt}
            hidden={{ id: e.id }}
            submit="save"
            onCancel={() => setEditing(false)}
            onSuccess={() => setEditing(false)}
          />
        </Dialog>
      )}
    </>
  );
}
