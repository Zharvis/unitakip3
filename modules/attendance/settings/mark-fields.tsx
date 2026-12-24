"use client";

import { useState } from "react";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n/client";
import { suggestMarkCode } from "../marking";
import { formatPercent, PERCENT_STEP } from "../rate";

/**
 * A Roll call mark's name and code in its Settings editor. Adding a mark (no `entry`), the code
 * follows the suggestion from the name until the admin types one of their own; an existing mark's
 * code is the admin's own, so renaming it leaves the code alone. The code field has no `maxLength`:
 * it counts UTF-16 units, and a valid code may be two astral characters; saving checks the length.
 */
export function MarkFields({
  entry,
  takenCodes = [],
  nameCaption,
  namePlaceholder,
}: {
  entry?: { name: string; code: string };
  takenCodes?: readonly string[];
  nameCaption: string;
  namePlaceholder?: string;
}) {
  const { t } = useI18n();
  const [code, setCode] = useState(entry?.code ?? "");
  const [codeTouched, setCodeTouched] = useState(entry !== undefined);

  return (
    <>
      <Field>
        <FieldLabel>{nameCaption}</FieldLabel>
        <Input
          name="name"
          required
          defaultValue={entry?.name}
          placeholder={namePlaceholder}
          onValueChange={(name, details) => {
            if (!codeTouched && details.reason !== "reset") setCode(suggestMarkCode(name, takenCodes));
          }}
        />
      </Field>
      <Field className="w-20">
        <FieldLabel>{t("attendance.settings.code")}</FieldLabel>
        <Input
          name="code"
          required
          value={code}
          defaultValue={entry?.code ?? ""}
          onValueChange={(next, details) => {
            setCode(next);
            // A form reset starts over: a new mark's code follows its name again.
            setCodeTouched(details.reason === "reset" ? entry !== undefined : true);
          }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={t("attendance.settings.codePlaceholder")}
          className="font-semibold lowercase"
        />
      </Field>
    </>
  );
}

/**
 * A Roll call mark's Mark weight in its Settings editor (docs/CONTEXT.md, "Mark weight"): a
 * "Counts toward attendance rate" switch, and when it is on, a 0–100% slider in steps of 5 that
 * shows its value (arrow keys move one step). Off is Not counted, which is not 0%. Submits `weight`:
 * empty for Not counted, else the percentage. Present and absent (`fixed`) show their weight with
 * both controls disabled, and submit nothing.
 */
export function WeightField({ weight, fixed }: { weight: number | null; fixed: boolean }) {
  const { t } = useI18n();
  const [counts, setCounts] = useState(weight !== null);
  const [value, setValue] = useState(weight ?? 100);
  const percent = formatPercent(t, value);

  return (
    <fieldset className="flex w-full flex-col gap-1.5">
      <legend className="sr-only">{t("attendance.settings.weight")}</legend>
      {!fixed && <input type="hidden" name="weight" value={counts ? String(value) : ""} />}
      <label className="inline-flex items-center gap-2 text-sm font-semibold">
        <Switch checked={counts} onCheckedChange={setCounts} disabled={fixed} />
        {t("attendance.settings.weight")}
      </label>
      {counts && (
        <div className="flex items-center gap-3">
          <Slider
            value={value}
            onValueChange={(next) => {
              if (typeof next === "number") setValue(next);
            }}
            min={0}
            max={100}
            step={PERCENT_STEP}
            disabled={fixed}
            format={(v) => formatPercent(t, v)}
            className="min-w-40 flex-1"
          >
            <SliderControl>
              <SliderTrack>
                <SliderIndicator />
                <SliderThumb aria-label={t("attendance.settings.weightSlider")} />
              </SliderTrack>
            </SliderControl>
          </Slider>
          <output className="w-12 text-end text-sm font-semibold tabular-nums">{percent}</output>
        </div>
      )}
      <p className="text-sm text-mute">{t(fixed ? "attendance.settings.weightFixed" : "attendance.settings.weightNote")}</p>
    </fieldset>
  );
}

/**
 * Whether tapping a student's name in a Roll call gives this mark (docs/modules/attendance.md, "Tap
 * order"), in its Settings editor. Submits `on_tap`; present and absent (`fixed`) are always on it,
 * so they show the switch on and disabled, and submit nothing.
 */
export function TapField({ onTap, fixed }: { onTap: boolean; fixed: boolean }) {
  const { t } = useI18n();
  const [on, setOn] = useState(onTap);

  return (
    <div className="flex w-full flex-col gap-1.5">
      {!fixed && <input type="hidden" name="on_tap" value={String(on)} />}
      <label className="inline-flex items-center gap-2 text-sm font-semibold">
        <Switch checked={on} onCheckedChange={setOn} disabled={fixed} />
        {t("attendance.settings.tap")}
      </label>
      <p className="text-sm text-mute">{t(fixed ? "attendance.settings.tapFixed" : "attendance.settings.tapNote")}</p>
    </div>
  );
}
