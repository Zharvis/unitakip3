"use client";

import { useState, useTransition } from "react";
import type { ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import { localDayKey } from "@/lib/time";
import { DateField } from "@/components/date-time-inputs";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { replaceRollCallDay } from "@/modules/attendance/roll-call-date";
import { setRollCallDate } from "../actions";
import { callAction } from "@/lib/call-action";

/** Modal dialog letting Staff change a Roll call's date (keeping wall-clock time, disallowing future dates). */
export function ChangeDateDialog({
  rollCallId,
  startedAt,
  onOptimisticChange,
  onClose,
  onError,
}: {
  rollCallId: number;
  startedAt: string;
  onOptimisticChange: (nextStartedAt: string) => void;
  onClose: () => void;
  onError: (res: ActionState) => void;
}) {
  const { t, f } = useI18n();
  const currentDay = localDayKey(startedAt);
  const [draftDay, setDraftDay] = useState(currentDay);
  const [saving, startSave] = useTransition();
  const today = localDayKey(new Date());
  const preview = replaceRollCallDay(startedAt, draftDay);
  const isFutureError = draftDay !== "" && !preview.ok && preview.error === "future";

  return (
    <Dialog title={t("attendance.take.changeDate")} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!preview.ok) return;
          if (draftDay === currentDay) {
            onClose();
            return;
          }
          onClose();
          startSave(async () => {
            onOptimisticChange(preview.startedAt);
            onError(await callAction(() => setRollCallDate(rollCallId, draftDay)));
          });
        }}
      >
        <Field>
          <FieldLabel>{t("attendance.take.dateLabel")}</FieldLabel>
          <DateField value={draftDay} onValueChange={(v) => setDraftDay(v ?? "")} max={today} required autoFocus />
        </Field>
        <p className="text-xs text-mute">{t("attendance.take.dateHint", { time: f.time(startedAt) })}</p>
        {isFutureError && (
          <p role="alert" className="text-xs font-semibold text-danger">
            {t("attendance.errors.futureDate")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={saving || !preview.ok}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
