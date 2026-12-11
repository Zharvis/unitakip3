import {
  Menu,
  MenuContent as UiMenuContent,
  MenuGroup,
  MenuGroupLabel as UiMenuGroupLabel,
  MenuItem as UiMenuItem,
  MenuItemIcon,
  MenuSeparator as UiMenuSeparator,
  MenuTrigger as UiMenuTrigger,
} from "@ui-sdk/react/menu";
import { btn } from "@/components/ui";
import { cx } from "@/components/ui/cx";

type MenuTriggerProps = React.ComponentProps<typeof UiMenuTrigger> & {
  /** One of the house button looks; leave it out for a trigger styled by `className` alone. */
  variant?: keyof typeof btn;
};

export function MenuTrigger({ variant, className, ...props }: MenuTriggerProps) {
  return <UiMenuTrigger {...props} className={variant ? cx(btn[variant], className) : className} />;
}

/** The menu's popup; opens under the trigger's end edge unless `side` and `align` say otherwise. */
export function MenuContent({
  className,
  align = "end",
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof UiMenuContent>) {
  return (
    <UiMenuContent
      align={align}
      sideOffset={sideOffset}
      {...props}
      className={cx(
        "max-h-(--available-height) min-w-44 origin-(--transform-origin) space-y-0.5 overflow-y-auto overscroll-contain rounded-[var(--radius-room)] border border-line bg-surface p-1.5 text-ink shadow-[var(--shadow-lift)] outline-none transition-[opacity,translate] duration-100 data-starting-style:-translate-y-1 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none",
        className,
      )}
    />
  );
}

export function MenuItem({ className, ...props }: React.ComponentProps<typeof UiMenuItem>) {
  return (
    <UiMenuItem
      {...props}
      className={cx(
        "flex w-full cursor-pointer items-center gap-2.5 rounded-[0.625rem] px-2.5 py-2 text-start text-sm font-semibold text-ink outline-none transition-colors select-none data-disabled:cursor-not-allowed data-disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-pine/40 data-highlighted:bg-sunken [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-mute",
        className,
      )}
    />
  );
}

export function MenuGroupLabel({ className, ...props }: React.ComponentProps<typeof UiMenuGroupLabel>) {
  return <UiMenuGroupLabel {...props} className={cx("px-2.5 pt-2 pb-1 text-xs font-bold text-mute", className)} />;
}

export function MenuSeparator({ className, ...props }: React.ComponentProps<typeof UiMenuSeparator>) {
  return <UiMenuSeparator {...props} className={cx("my-1 h-px bg-line", className)} />;
}

export { Menu, MenuGroup, MenuItemIcon };
