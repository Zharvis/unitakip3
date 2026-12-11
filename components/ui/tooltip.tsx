import {
  createTooltipController,
  Tooltip,
  TooltipContent as UiTooltipContent,
  TooltipTrigger,
} from "@ui-sdk/react/tooltip";
import { cx } from "@/components/ui/cx";

/** The hint itself: plain text on the dark chip, under its trigger unless `side` says otherwise. */
export function TooltipContent<Payload = unknown>({
  className,
  side = "bottom",
  sideOffset = 6,
  collisionPadding = 16,
  ...props
}: React.ComponentProps<typeof UiTooltipContent<Payload>>) {
  return (
    <UiTooltipContent<Payload>
      side={side}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      {...props}
      className={cx(
        "pointer-events-none max-w-xs overflow-visible rounded-xl border-0 bg-ink-strong px-2.5 py-1 text-xs font-semibold text-surface shadow-[var(--shadow-lift)]",
        className,
      )}
    />
  );
}

export { createTooltipController, Tooltip, TooltipTrigger };
