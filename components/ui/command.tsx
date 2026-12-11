import {
  Command,
  CommandEmpty as UiCommandEmpty,
  CommandGroup,
  CommandGroupLabel as UiCommandGroupLabel,
  CommandInput as UiCommandInput,
  CommandItem as UiCommandItem,
  CommandList as UiCommandList,
} from "@ui-sdk/react/command";
import { input } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/** The search field over a `CommandList`, in the house field style. Focus stays in it; name it with `aria-label`. */
export function CommandInput({ className, ...props }: React.ComponentProps<typeof UiCommandInput>) {
  return <UiCommandInput {...props} className={cx(input, className)} />;
}

/** The always-shown list of commands. Give it a height limit (or `min-h-0 flex-1` in a column) to scroll. */
export function CommandList({ className, ...props }: React.ComponentProps<typeof UiCommandList>) {
  return <UiCommandList {...props} className={cx("overflow-y-auto overscroll-contain empty:hidden", className)} />;
}

/** One command. `Command`'s `onAction` gets its `value` on Enter or a click; the highlighted one is tinted. */
export function CommandItem({ className, ...props }: React.ComponentProps<typeof UiCommandItem>) {
  return (
    <UiCommandItem
      {...props}
      className={cx(
        "flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-start transition-colors outline-none select-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-pine-soft/70",
        className,
      )}
    />
  );
}

export function CommandGroupLabel({ className, ...props }: React.ComponentProps<typeof UiCommandGroupLabel>) {
  return <UiCommandGroupLabel {...props} className={cx("px-2 pb-0.5 text-[0.6875rem] font-bold text-mute", className)} />;
}

/** What shows, and is read out, while no command matches the search. */
export function CommandEmpty({ className, ...props }: React.ComponentProps<typeof UiCommandEmpty>) {
  return <UiCommandEmpty {...props} className={cx("py-4 text-center text-xs text-mute empty:hidden", className)} />;
}

export { Command, CommandGroup };
