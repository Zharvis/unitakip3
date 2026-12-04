"use client";

import { useMemo, useState } from "react";
import { CalendarPlus } from "lucide-react";
import type { ExceptionFields } from "@/modules/schedules/exception-times";
import { useI18n } from "@/lib/i18n/client";
import { addException, addExceptionForStudents } from "@/app/[lang]/(staff)/(schedules)/exceptions/actions";
import { DialogButton, useCloseDialog } from "@/components/dialog-button";
import { btn, input, label } from "@/components/ui";
import { ExceptionForm, type ExceptionFormProps } from "./exception-form";

/** Who the Exception is added for. */
export type ExceptionTarget =
  /** One Student, fixed (the student page, the board). */
  | { kind: "student"; studentId: number; name: string }
  /** One Student, picked at the top of the dialog (the Upcoming Exceptions overview). */
  | { kind: "pick"; students: readonly { id: number; firstName: string; lastName: string }[] }
  /** Each of these Students gets their own (the student list's selection). */
  | { kind: "many"; studentIds: readonly number[] };

/**
 * "Add one-off entry": a button that opens the one Exception dialog (docs/CONTEXT.md, "UI
 * conventions"), for a fixed Student, a picked one or several. `initial` is taken when the dialog
 * opens (a function, for times that follow a moving instant such as the board's).
 */
export function AddExceptionButton({
  target,
  locations,
  initial,
  variant = "secondary",
}: {
  target: ExceptionTarget;
  locations: ExceptionFormProps["locations"];
  initial: Partial<ExceptionFields> | (() => Partial<ExceptionFields>);
  variant?: keyof typeof btn;
}) {
  const { t } = useI18n();
  const [start, setStart] = useState<Partial<ExceptionFields>>({});
  const title =
    target.kind === "student"
      ? t("students.exceptions.forName", { name: target.name })
      : target.kind === "many"
        ? t("students.selection.exception.title", { count: target.studentIds.length })
        : t("exceptionsOverview.addTitle");
  return (
    <DialogButton
      label={t("students.exceptions.add")}
      icon={<CalendarPlus aria-hidden />}
      title={title}
      variant={variant}
      onOpen={() => setStart(typeof initial === "function" ? initial() : initial)}
    >
      <ExceptionDialogForm target={target} locations={locations} initial={start} />
    </DialogButton>
  );
}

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
  if (target.kind === "many") {
    return (
      <>
        <p className="text-sm text-mute">{t("students.selection.exception.hint")}</p>
        <ExceptionForm
          {...shared}
          action={addExceptionForStudents}
          hidden={{ student_ids: target.studentIds.join(",") }}
          // Says how many got one and how many were skipped, next to the button.
          onSuccess={(s) => close(s.notice)}
        />
      </>
    );
  }
  if (target.students.length === 0) {
    return <p className="text-sm text-mute">{t("exceptionsOverview.noStudents")}</p>;
  }
  return <ExceptionForm {...shared} action={addException} lead={<StudentPicker students={target.students} />} />;
}

/** The required student dropdown at the top of the overview's dialog: starts empty, by full name. */
function StudentPicker({ students }: { students: readonly { id: number; firstName: string; lastName: string }[] }) {
  const { t, f } = useI18n();
  const options = useMemo(
    () =>
      students
        .map((s) => ({ id: s.id, name: t("common.fullName", { first: s.firstName, last: s.lastName }) }))
        .toSorted((a, b) => f.compare(a.name, b.name)),
    [students, t, f],
  );
  return (
    <label className={`${label} sm:col-span-2`}>
      {t("common.student")}
      <select name="student_id" required defaultValue="" data-autofocus className={input}>
        <option value="" disabled>
          {t("common.pickStudent")}
        </option>
        {options.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}
