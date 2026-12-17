"use client";

import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DateTimeField } from "@/components/date-time-inputs";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { cycleLabel, type Cycle } from "@/lib/cycles";
import { useI18n } from "@/lib/i18n/client";
import { scheduleDraftAction } from "../actions";

/** "Schedule publish…" on the draft (ADR 0018): a publish time, optionally filled in from an upcoming Cycle. */
export function ScheduleDraftDialog({
  upcomingCycles,
  onClose,
}: {
  upcomingCycles: readonly Cycle[];
  onClose: () => void;
}) {
  const { t, f } = useI18n();
  const [cycleId, setCycleId] = useState("");
  const cycle = upcomingCycles.find((c) => String(c.id) === cycleId) ?? null;
  const cycleItems = [
    { value: "", label: t("duties.planned.noCycle") },
    ...upcomingCycles.map((c) => ({ value: String(c.id), label: cycleLabel({ t, f }, c) })),
  ];
  const publishAtLabel = t("duties.planned.publishAt");

  return (
    <Dialog title={t("duties.planned.scheduleTitle")} onClose={onClose} swipeToClose>
      <ActionForm action={scheduleDraftAction} className="flex flex-col gap-4">
        <p className="text-sm text-ink">{t("duties.planned.scheduleIntro")}</p>
        {upcomingCycles.length > 0 && (
          <Field>
            <FieldLabel>{t("duties.planned.cycle")}</FieldLabel>
            <Select items={cycleItems} value={cycleId} onValueChange={(next) => setCycleId(next ?? "")}>
              <SelectTrigger />
              <SelectContent>
                {cycleItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>{t("duties.planned.cycleHint")}</FieldDescription>
          </Field>
        )}
        <FieldSet>
          <FieldLegend>{publishAtLabel}</FieldLegend>
          {/* Remounted per Cycle: the field takes the Cycle's first day as its new starting value. */}
          <DateTimeField
            key={cycleId}
            name="publishAt"
            required
            aria-label={publishAtLabel}
            defaultValue={cycle ? `${cycle.firstDay}T00:00` : ""}
          />
        </FieldSet>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <SubmitButton>
            <CalendarClock aria-hidden />
            {t("duties.planned.scheduleConfirm")}
          </SubmitButton>
        </div>
      </ActionForm>
    </Dialog>
  );
}
