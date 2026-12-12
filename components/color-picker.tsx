"use client";

import { useState } from "react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChevronDown } from "lucide-react";
import {
  ColorPicker as UiColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from "@/components/ui/color-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CHANNEL_B_SWATCHES } from "@/lib/color-swatches";
import { useI18n } from "@/lib/i18n/client";
import { Tip } from "@/components/ui/tooltip";

/**
 * Curated OKLCH Channel B colour picker with a custom colour behind "Custom colour".
 * Submits a standard `#rrggbb` value under `name` and resets with its enclosing `<form>`.
 */
export function ColorPicker({
  name = "color",
  defaultValue,
  ariaLabel,
  className = "",
}: {
  name?: string;
  defaultValue: string;
  ariaLabel?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const labelText = ariaLabel ?? t("common.colour");

  return (
    <UiColorPicker
      name={name}
      defaultValue={defaultValue.trim().toLowerCase()}
      format="hex"
      space="hsv"
      aria-label={labelText}
      onValueChange={(_, details) => {
        if (details.reason === "reset") setOpen(false);
      }}
      className={`relative inline-block ${className}`}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <Tip label={labelText}>
          <PopoverTrigger
            aria-label={labelText}
            className="inline-flex h-9 w-14 cursor-pointer items-center justify-center gap-1.5 rounded-[0.75rem] bg-surface px-2 text-mute shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-lift)]"
          >
            <span aria-hidden className="dot size-4 shrink-0 rounded-full [--c:var(--color-picker-color)]" />
            <ChevronDown aria-hidden className="size-3.5 shrink-0" />
          </PopoverTrigger>
        </Tip>

        <PopoverContent aria-label={labelText} className="w-48 rounded-[1rem] p-2.5">
          <ColorPickerSwatches aria-label={labelText} className="grid grid-cols-4 gap-2">
            {CHANNEL_B_SWATCHES.map((swatch) => {
              const swatchLabel = t(`common.swatches.${swatch.id}`);
              return (
                <Tip key={swatch.id} label={swatchLabel}>
                  <ColorPickerSwatchItem
                    value={swatch.hex}
                    aria-label={swatchLabel}
                    onClick={() => setOpen(false)}
                    className={"bright" in swatch && swatch.bright ? "text-[var(--n-900)]" : "text-on-pine"}
                  />
                </Tip>
              );
            })}
          </ColorPickerSwatches>

          <Collapsible className="mt-2.5 border-t border-line pt-2">
            <CollapsibleTrigger className="group inline-flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-start text-xs font-semibold text-mute transition-colors hover:bg-surface-hover hover:text-ink">
              <span aria-hidden className="dot size-3.5 shrink-0 rounded-full [--c:var(--color-picker-color)]" />
              <span className="min-w-0 flex-1 truncate">{t("common.customColour")}</span>
              <ChevronDown aria-hidden className="size-3.5 shrink-0 transition-transform group-data-open:rotate-180" />
            </CollapsibleTrigger>
            <CollapsiblePanel className="flex flex-col gap-2.5 pt-2">
              <ColorPickerArea>
                <ColorPickerAreaThumb aria-label={t("common.colourShade")} />
              </ColorPickerArea>
              <ColorPickerSlider channel="hue">
                <ColorPickerSliderThumb aria-label={t("common.colourHue")} />
              </ColorPickerSlider>
              <ColorPickerInput aria-label={t("common.colourCode")} className="w-full font-mono text-xs" />
            </CollapsiblePanel>
          </Collapsible>
        </PopoverContent>
      </Popover>
    </UiColorPicker>
  );
}
