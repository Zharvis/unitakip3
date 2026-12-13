import {
  HoverCard,
  HoverCardContent as UiHoverCardContent,
  HoverCardTrigger,
} from "@ui-sdk/react/hover-card";
import { cx } from "@/components/ui/cx";

/** The preview card, in the house style: opens beside its link (to the end by default) like a popover. */
export function HoverCardContent({
  className,
  side = "right",
  align = "start",
  sideOffset = 6,
  collisionPadding = 8,
  ...props
}: React.ComponentProps<typeof UiHoverCardContent>) {
  return (
    <UiHoverCardContent
      side={side}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      {...props}
      className={cx(
        "origin-(--transform-origin) rounded-[var(--radius-room)] border-0 bg-surface p-1.5 text-sm font-normal text-ink shadow-[var(--shadow-lift)] transition-[opacity,translate] duration-100 outline-none data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none",
        className,
      )}
    />
  );
}

export { HoverCard, HoverCardTrigger };
