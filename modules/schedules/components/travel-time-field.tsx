"use client";

// The staff plan editor's Travel time field. Like every other change on that page it saves as soon
// as it is made (a typed value once committed, each step button press), with no save button.

import { useId, useState, useTransition } from "react";
import { Minus, Plus } from "lucide-react";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@/components/ui/number-input";
import type { ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import { useSaveTracker } from "@/modules/schedules/components/save-status";

export function TravelTimeField({
  studentId,
  minutes,
  range,
  action,
}: {
  studentId: number;
  minutes: number | null;
  range: { min: number; max: number };
  /** Takes `id` and `travel_minutes` (empty clears it). */
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
}) {
  const { t } = useI18n();
  const track = useSaveTracker();
  const hintId = useId();
  const [value, setValue] = useState(minutes);
  const [saved, setSaved] = useState(minutes);
  const [error, setError] = useState<Message | null>(null);
  const [, startTransition] = useTransition();

  const save = (next: number | null) => {
    if (next === saved) return;
    const form = new FormData();
    form.set("id", String(studentId));
    form.set("travel_minutes", next === null ? "" : String(next));
    startTransition(async () => {
      const res = await track(() => action(null, form));
      setError(res?.error ?? null);
      if (!res?.error) setSaved(next);
    });
  };

  return (
    <div className="mb-4 flex flex-col gap-1">
      <Field>
        <FieldLabel>{t("students.travelTime.label")}</FieldLabel>
        <span className="flex flex-wrap items-center gap-2 text-sm text-mute">
          <NumberInput
            name="travel_minutes"
            min={range.min}
            max={range.max}
            step={1}
            value={value}
            onValueChange={setValue}
            onValueCommit={save}
          >
            <NumberInputGroup className="w-36">
              <NumberInputDecrement aria-label={t("input.decrease")}>
                <Minus aria-hidden />
              </NumberInputDecrement>
              <NumberInputControl aria-describedby={hintId} className="text-center" />
              <NumberInputIncrement aria-label={t("input.increase")}>
                <Plus aria-hidden />
              </NumberInputIncrement>
            </NumberInputGroup>
          </NumberInput>
          <span>{t("students.travelTime.unit")}</span>
          {/* Said next to the field, not as its placeholder: a placeholder this long doesn't fit. */}
          {value === null && <span className="italic">{t("students.travelTime.notSet")}</span>}
        </span>
      </Field>
      <p id={hintId} className="text-xs text-mute">
        {t("students.travelTime.hint", range)}
      </p>
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {t.message(error)}
        </p>
      )}
    </div>
  );
}
