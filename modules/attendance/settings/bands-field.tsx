"use client";

import { useState } from "react";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@/components/ui/slider";
import { useI18n } from "@/lib/i18n/client";
import { formatPercent, PERCENT_STEP as STEP, type Levels } from "../rate";

/**
 * The Rate band levels in their Settings editor (docs/CONTEXT.md, "Rate band"): one two-handle
 * slider from 0% to 100% in steps of 5, its track red below the lower handle, yellow between the
 * handles and green from the upper one. The handles can't meet or cross: each stops one step short
 * of the other. Each shows its value; arrow keys move one step. Submits `lower` and `upper`.
 */
export function BandsField({ levels }: { levels: Levels }) {
  const { t } = useI18n();
  const [[lower, upper], setBands] = useState<number[]>([levels.lower, levels.upper]);

  return (
    <div className="flex w-full flex-col gap-2">
      {/* A range slider submits "lower/upper" under one name; the action reads two fields. */}
      <input type="hidden" name="lower" value={lower} />
      <input type="hidden" name="upper" value={upper} />
      <Slider
        aria-label={t("attendance.settings.bands")}
        defaultValue={[levels.lower, levels.upper]}
        onValueChange={(value) => {
          if (Array.isArray(value)) setBands(value);
        }}
        min={0}
        max={100}
        step={STEP}
        minStepsBetweenThumbs={1}
        thumbAlignment="center"
        format={(value) => formatPercent(t, value)}
      >
        {/* Thumbs sit on their value, so the colours change under each one; the padding keeps them inside. */}
        <SliderControl className="px-2.5">
          <SliderTrack>
            {/* The indicator is the yellow band; its two ends paint the rest of the track. */}
            <div className="absolute inset-0 overflow-hidden rounded-full">
              <SliderIndicator className="rounded-none bg-warn before:absolute before:inset-y-0 before:end-full before:w-[100vw] before:bg-danger after:absolute after:inset-y-0 after:start-full after:w-[100vw] after:bg-ok" />
            </div>
            <SliderThumb index={0} variant="neutral" aria-label={t("attendance.settings.yellowFrom")} />
            <SliderThumb index={1} variant="neutral" aria-label={t("attendance.settings.greenFrom")} />
          </SliderTrack>
        </SliderControl>
      </Slider>
      <p className="text-sm text-mute tabular-nums" aria-live="polite">
        {t("attendance.settings.bandsSummary", { lower: lower / 100, upper: upper / 100 })}
      </p>
    </div>
  );
}
