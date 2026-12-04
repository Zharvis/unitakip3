"use client";

import { useState, type CSSProperties } from "react";
import { useI18n } from "@/lib/i18n/client";
import type { Levels } from "../rate";

const STEP = 5;

/**
 * The Rate band levels in their Settings editor (docs/CONTEXT.md, "Rate band"): one two-handle
 * slider from 0% to 100% in steps of 5, its track red below the lower handle, yellow between the
 * handles and green from the upper one. The handles can't meet or cross: each stops one step short
 * of the other. Each shows its value; arrow keys move one step. Submits `lower` and `upper`.
 */
export function BandsField({ levels }: { levels: Levels }) {
  const { t } = useI18n();
  const [lower, setLower] = useState(levels.lower);
  const [upper, setUpper] = useState(levels.upper);
  const percent = (value: number) => t("attendance.percent", { value: value / 100 });

  return (
    <fieldset className="flex w-full flex-col gap-2">
      <legend className="sr-only">{t("attendance.settings.bands")}</legend>
      <input type="hidden" name="lower" value={lower} />
      <input type="hidden" name="upper" value={upper} />
      <div className="band-range" style={{ "--lower": `${lower}%`, "--upper": `${upper}%` } as CSSProperties}>
        <input
          type="range"
          min={0}
          max={100}
          step={STEP}
          value={lower}
          onChange={(e) => setLower(Math.min(Number(e.target.value), upper - STEP))}
          aria-label={t("attendance.settings.yellowFrom")}
          aria-valuetext={percent(lower)}
        />
        <input
          type="range"
          min={0}
          max={100}
          step={STEP}
          value={upper}
          onChange={(e) => setUpper(Math.max(Number(e.target.value), lower + STEP))}
          aria-label={t("attendance.settings.greenFrom")}
          aria-valuetext={percent(upper)}
        />
      </div>
      <p className="text-sm text-mute tabular-nums" aria-live="polite">
        {t("attendance.settings.bandsSummary", { lower: lower / 100, upper: upper / 100 })}
      </p>
    </fieldset>
  );
}
