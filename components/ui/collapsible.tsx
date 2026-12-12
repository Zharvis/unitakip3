import { Collapsible, CollapsiblePanel, CollapsibleTrigger as UiCollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { cx } from "@/components/ui/cx";

/** The button that shows and hides a `CollapsiblePanel`; style its open state with `data-open:`. */
export function CollapsibleTrigger({ className, ...props }: React.ComponentProps<typeof UiCollapsibleTrigger>) {
  return <UiCollapsibleTrigger {...props} className={cx("cursor-pointer data-disabled:cursor-not-allowed", className)} />;
}

export { Collapsible, CollapsiblePanel };
