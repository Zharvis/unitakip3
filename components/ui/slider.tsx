import {
  Slider as UiSlider,
  SliderControl as UiSliderControl,
  SliderIndicator as UiSliderIndicator,
  SliderThumb as UiSliderThumb,
  SliderTrack as UiSliderTrack,
  SliderValue,
} from "@ui-sdk/react/slider";
import { cx } from "@/components/ui/cx";

/** Thumbs stay inside the track at both ends, as a native range's do. */
export function Slider({ thumbAlignment = "edge", ...props }: React.ComponentProps<typeof UiSlider>) {
  return <UiSlider thumbAlignment={thumbAlignment} {...props} />;
}

export function SliderControl({ className, ...props }: React.ComponentProps<typeof UiSliderControl>) {
  return (
    <UiSliderControl
      {...props}
      className={cx("flex h-6 cursor-pointer items-center data-disabled:cursor-not-allowed data-disabled:opacity-50", className)}
    />
  );
}

export function SliderTrack({ className, ...props }: React.ComponentProps<typeof UiSliderTrack>) {
  return <UiSliderTrack {...props} className={cx("h-1.5 w-full rounded-full bg-line-strong", className)} />;
}

export function SliderIndicator({ className, ...props }: React.ComponentProps<typeof UiSliderIndicator>) {
  return <UiSliderIndicator {...props} className={cx("rounded-full bg-pine", className)} />;
}

const thumbRing = { accent: "border-pine", neutral: "border-ink" };

/** `variant="neutral"` rings the thumb in ink, for a track whose colours carry the meaning. */
export function SliderThumb({
  variant = "accent",
  className,
  ...props
}: React.ComponentProps<typeof UiSliderThumb> & { variant?: keyof typeof thumbRing }) {
  return (
    <UiSliderThumb
      {...props}
      className={cx(
        `size-5 rounded-full border-2 bg-surface shadow-[var(--shadow-card)] transition-[scale] duration-150 ease-out has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pine data-dragging:scale-[1.12] ${thumbRing[variant]}`,
        className,
      )}
    />
  );
}

export { SliderValue };
