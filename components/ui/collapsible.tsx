import { Collapsible, CollapsiblePanel, CollapsibleTrigger as UiCollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ChevronRight } from "lucide-react";
import { cx } from "@/components/ui/cx";

/** The button that shows and hides a `CollapsiblePanel`; style its open state with `data-open:`. */
export function CollapsibleTrigger({ className, ...props }: React.ComponentProps<typeof UiCollapsibleTrigger>) {
  return <UiCollapsibleTrigger {...props} className={cx("cursor-pointer data-disabled:cursor-not-allowed", className)} />;
}

/** The chevron at the start of a `CollapsibleTrigger` (give the trigger `group`): turns down while open. */
export function CollapsibleChevron({ className }: { className?: string }) {
  return (
    <ChevronRight
      aria-hidden
      className={`size-4 shrink-0 transition-transform duration-200 group-data-open:rotate-90 motion-reduce:transition-none rtl:rotate-180 rtl:group-data-open:rotate-90 ${className ?? ""}`}
    />
  );
}

export { Collapsible, CollapsiblePanel };
