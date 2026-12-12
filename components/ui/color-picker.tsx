import {
  ColorPicker,
  ColorPickerArea as UiColorPickerArea,
  ColorPickerAreaThumb as UiColorPickerAreaThumb,
  ColorPickerInput as UiColorPickerInput,
  ColorPickerSlider as UiColorPickerSlider,
  ColorPickerSliderThumb as UiColorPickerSliderThumb,
  ColorPickerSwatches,
  ColorPickerSwatchItem as UiColorPickerSwatchItem,
} from "@ui-sdk/react/color-picker";
import { Check } from "lucide-react";
import { input } from "@/components/ui";
import { cx } from "@/components/ui/cx";

const thumb =
  "size-4 rounded-full border-2 border-white bg-(--color-picker-color) shadow-[var(--shadow-card)] [translate:-50%_-50%] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pine";

/** A preset colour as a house dot (`.dot` clamps the colour per theme), ticked while it is the value. */
export function ColorPickerSwatchItem({ className, children, ...props }: React.ComponentProps<typeof UiColorPickerSwatchItem>) {
  return (
    <UiColorPickerSwatchItem
      {...props}
      className={cx(
        "dot group relative mx-auto grid size-7 cursor-pointer place-items-center rounded-full transition-transform [--c:var(--color-picker-color)] hover:scale-110 data-selected:ring-2 data-selected:ring-ink-strong data-selected:ring-offset-2 data-selected:ring-offset-surface",
        className,
      )}
    >
      {children ?? <Check aria-hidden className="hidden size-3.5 stroke-[2.75] group-data-selected:block" />}
    </UiColorPickerSwatchItem>
  );
}

/** The saturation and brightness surface. Put a `ColorPickerAreaThumb` in it. */
export function ColorPickerArea({ className, ...props }: React.ComponentProps<typeof UiColorPickerArea>) {
  return (
    <UiColorPickerArea
      {...props}
      className={cx("relative h-24 w-full cursor-crosshair touch-none rounded-lg [background:var(--color-area-background)]", className)}
    />
  );
}

export function ColorPickerAreaThumb({ className, ...props }: React.ComponentProps<typeof UiColorPickerAreaThumb>) {
  return <UiColorPickerAreaThumb {...props} className={cx(thumb, className)} />;
}

/** One channel's rail, like `channel="hue"`. Put a `ColorPickerSliderThumb` in it. */
export function ColorPickerSlider({ className, ...props }: React.ComponentProps<typeof UiColorPickerSlider>) {
  return (
    <UiColorPickerSlider
      {...props}
      className={cx("relative h-3 w-full cursor-pointer touch-none rounded-full [background:var(--color-slider-background)]", className)}
    />
  );
}

export function ColorPickerSliderThumb({ className, ...props }: React.ComponentProps<typeof UiColorPickerSliderThumb>) {
  return <UiColorPickerSliderThumb {...props} className={cx(`top-1/2 ${thumb}`, className)} />;
}

/** The colour as text; reads any CSS colour on Enter or blur. */
export function ColorPickerInput({ className, ...props }: React.ComponentProps<typeof UiColorPickerInput>) {
  return <UiColorPickerInput {...props} className={cx(input, className)} />;
}

export { ColorPicker, ColorPickerSwatches };
