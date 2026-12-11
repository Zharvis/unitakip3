import {
  SegmentedControl as UiSegmentedControl,
  SegmentedControlItem as UiSegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { cx } from "@/components/ui/cx";

/** One choice out of a few, as a row of segments on a sunken pill; the checked one is raised. */
export function SegmentedControl({ className, ...props }: React.ComponentProps<typeof UiSegmentedControl>) {
  return (
    <UiSegmentedControl
      {...props}
      className={cx(
        "relative inline-flex shrink-0 items-center gap-0.5 rounded-full bg-sunken p-0.5 data-disabled:opacity-50",
        className,
      )}
    />
  );
}

export function SegmentedControlItem({ className, ...props }: React.ComponentProps<typeof UiSegmentedControlItem>) {
  return (
    <UiSegmentedControlItem
      {...props}
      className={cx(
        "grid h-7 min-w-7 cursor-pointer place-items-center rounded-full text-mute transition-[background-color,color,box-shadow] hover:text-ink data-checked:bg-surface data-checked:text-ink data-checked:shadow-[var(--shadow-card)] data-disabled:cursor-not-allowed",
        className,
      )}
    />
  );
}
