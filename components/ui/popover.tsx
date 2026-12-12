import {
  Popover,
  PopoverClose,
  PopoverContent as UiPopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { cx } from "@/components/ui/cx";

/** The panel, in the house style: hangs below its trigger (or `anchor`) from the start edge. */
export function PopoverContent({
  className,
  side = "bottom",
  align = "start",
  sideOffset = 6,
  collisionPadding = 8,
  ...props
}: React.ComponentProps<typeof UiPopoverContent>) {
  return (
    <UiPopoverContent
      side={side}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      {...props}
      className={cx(
        "origin-(--transform-origin) rounded-[var(--radius-room)] border-0 bg-surface p-3 text-sm font-normal text-ink shadow-[var(--shadow-lift)] transition-[opacity,translate] duration-100 outline-none data-ending-style:opacity-0 data-starting-style:-translate-y-1 data-starting-style:opacity-0 motion-reduce:transition-none",
        className,
      )}
    />
  );
}

export { Popover, PopoverClose, PopoverDescription, PopoverTitle, PopoverTrigger };
