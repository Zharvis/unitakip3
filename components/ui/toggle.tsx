import { Toggle as UiToggle, ToggleGroup, ToggleIcon } from "@ui-sdk/react/toggle";
import { cx } from "@/components/ui/cx";

/** A button that stays pressed (`data-pressed`). Its look comes from `className`. */
export function Toggle({ className, ...props }: React.ComponentProps<typeof UiToggle>) {
  return <UiToggle {...props} className={cx("cursor-pointer data-disabled:cursor-not-allowed data-disabled:opacity-50", className)} />;
}

export { ToggleGroup, ToggleIcon };
