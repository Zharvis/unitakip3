"use client";

import { useMemo, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { defaultExceptionTimes, type ExceptionFields } from "@/modules/schedules/exception-times";
import type { ActiveStudent } from "@/lib/students";
import { useI18n } from "@/lib/i18n/client";
import { addException } from "@/app/[lang]/(staff)/(schedules)/exceptions/actions";
import { DialogButton, useCloseDialog } from "@/components/dialog-button";
import type { ButtonVariant } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { ExceptionForm, type ExceptionFormProps } from "./exception-form";

/** Who the Exception is added for. */
export type ExceptionTarget =
  /** One Student, fixed (the student page, the board). */
  | { kind: "student"; studentId: number; name: string }
  /** One Student, picked at the top of the dialog (the Upcoming Exceptions overview). */
  | { kind: "pick"; students: readonly ActiveStudent[] };

/**
 * A button that adds an Exception (UI: "one-off entry") through the one Exception dialog (docs/CONTEXT.md, "UI
 * conventions"), for a fixed Student or a picked one. `initial` is taken when the dialog
 * opens (a function, for times that follow a moving instant such as the board's); without it the
 * dialog starts at the moment it opens, so a page left open for an hour doesn't offer a past hour.
 */
export function AddExceptionButton({
  target,
  locations,
  initial = startNow,
  variant = "secondary",
  pageAction,
  defaultOpen = false,
}: {
  target: ExceptionTarget;
  locations: ExceptionFormProps["locations"];
  initial?: Partial<ExceptionFields> | (() => Partial<ExceptionFields>);
  variant?: ButtonVariant;
  /** Offer adding as a page action too (the phone's floating button), at this `order`. */
  pageAction?: { order: number };
  /** Start with the dialog open (the Exceptions page reached through its "add" link). */
  defaultOpen?: boolean;
}) {
  const { t } = useI18n();
  const [start, setStart] = useState<Partial<ExceptionFields>>(() =>
    defaultOpen ? (typeof initial === "function" ? initial() : initial) : {},
  );
  const title =
    target.kind === "student"
      ? t("students.exceptions.forName", { name: target.name })
      : t("exceptionsOverview.addTitle");
  return (
    <DialogButton
      label={t("students.exceptions.add")}
      icon={<CalendarPlus aria-hidden />}
      title={title}
      variant={variant}
      defaultOpen={defaultOpen}
      pageAction={pageAction && { key: "exception", icon: <CalendarPlus />, order: pageAction.order }}
      onOpen={() => setStart(typeof initial === "function" ? initial() : initial)}
    >
      <ExceptionDialogForm target={target} locations={locations} initial={start} />
    </DialogButton>
  );
}

const startNow = () => defaultExceptionTimes(new Date());

function ExceptionDialogForm({
  target,
  locations,
  initial,
}: {
  target: ExceptionTarget;
  locations: ExceptionFormProps["locations"];
  initial: Partial<ExceptionFields>;
}) {
  const { t } = useI18n();
  const close = useCloseDialog();
  const shared = { locations, initial, inDialog: true, onCancel: () => close(), onSuccess: () => close() };

  if (target.kind === "student") {
    return <ExceptionForm {...shared} action={addException} hidden={{ student_id: target.studentId }} />;
  }
  if (target.students.length === 0) {
    return <p className="text-sm text-mute">{t("exceptionsOverview.noStudents")}</p>;
  }
  return <ExceptionForm {...shared} action={addException} lead={<StudentPicker students={target.students} />} />;
}

/** The required student dropdown at the top of the overview's dialog: starts empty, by full name. */
function StudentPicker({ students }: { students: readonly ActiveStudent[] }) {
  const { t, f } = useI18n();
  const options = useMemo(
    () =>
      students
        .map((s) => ({ value: String(s.id), label: t("common.fullName", { first: s.firstName, last: s.lastName }) }))
        .toSorted((a, b) => f.compare(a.label, b.label)),
    [students, t, f],
  );
  return (
    <Field className="sm:col-span-2">
      <FieldLabel>{t("common.student")}</FieldLabel>
      <Select name="student_id" required items={options} placeholder={t("common.pickStudent")}>
        <SelectTrigger data-autofocus />
        <SelectContent>
          {options.map((s) => (
            <SelectItem key={s.value} value={s.value}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
