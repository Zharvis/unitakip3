"use client";

import { useState, type CSSProperties } from "react";
import { input, label } from "@/components/ui";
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
      <label className={label}>
        {nameCaption}
        <input
          name="name"
          required
          defaultValue={entry?.name}
          placeholder={namePlaceholder}
          onChange={(e) => !codeTouched && setCode(suggestMarkCode(e.target.value, takenCodes))}
          className={input}
        />
      </label>
      <label className={`${label} w-20`}>
        {t("attendance.settings.code")}
        <input
          name="code"
          required
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setCodeTouched(true);
          }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={t("attendance.settings.codePlaceholder")}
          className={`${input} font-semibold lowercase`}
        />
      </label>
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
        <button
          type="button"
          role="switch"
          aria-checked={counts}
          disabled={fixed}
          onClick={() => setCounts((c) => !c)}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            counts ? "bg-pine" : "bg-sunken"
          }`}
        >
          <span
            aria-hidden
            className={`inline-block size-4 rounded-full bg-surface shadow-sm transition-transform ${
              counts ? "translate-x-6 rtl:-translate-x-6" : "translate-x-1 rtl:-translate-x-1"
            }`}
          />
        </button>
        {t("attendance.settings.weight")}
      </label>
      {counts && (
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={100}
            step={PERCENT_STEP}
            value={value}
            disabled={fixed}
            onChange={(e) => setValue(Number(e.target.value))}
            className="range min-w-40 flex-1 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ "--fill": `${value}%` } as CSSProperties}
            aria-label={t("attendance.settings.weightSlider")}
            aria-valuetext={percent}
          />
          <output className="w-12 text-end text-sm font-semibold tabular-nums">{percent}</output>
        </div>
      )}
      <p className="text-sm text-mute">{t(fixed ? "attendance.settings.weightFixed" : "attendance.settings.weightNote")}</p>
    </fieldset>
  );
}
