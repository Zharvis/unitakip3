import {
  Select,
  SelectContent as UiSelectContent,
  SelectGroup,
  SelectGroupLabel as UiSelectGroupLabel,
  SelectItem as UiSelectItem,
  SelectItemIndicator,
  SelectSeparator as UiSelectSeparator,
  SelectTrigger as UiSelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronDown } from "lucide-react";
import { input } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/**
 * The select's button, in the house field style. Without children it shows the chosen label.
 * `unstyled` drops the field look, for a trigger that is a pill or a menu row.
 */
export function SelectTrigger({
  className,
  children,
  unstyled,
  ...props
}: React.ComponentProps<typeof UiSelectTrigger> & { unstyled?: boolean }) {
  if (unstyled) {
    return (
      <UiSelectTrigger {...props} className={className}>
        {children}
      </UiSelectTrigger>
    );
  }
  return (
    <UiSelectTrigger
      {...props}
      className={cx(
        `${input} inline-flex min-w-0 cursor-pointer items-center justify-between gap-2 text-start data-disabled:cursor-not-allowed data-disabled:opacity-50 data-open:ring-2 data-open:ring-pine/30`,
        className,
      )}
    >
      {children ?? (
        <>
          <SelectValue className="min-w-0 truncate data-placeholder:text-faint" />
          <ChevronDown aria-hidden className="size-4 shrink-0 text-faint" />
        </>
      )}
    </UiSelectTrigger>
  );
}

export function SelectContent({ className, sideOffset = 6, ...props }: React.ComponentProps<typeof UiSelectContent>) {
  return (
    <UiSelectContent
      sideOffset={sideOffset}
      {...props}
      className={cx(
        "max-h-(--available-height) min-w-(--anchor-width) origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-[var(--radius-card)] border-0 bg-surface p-1 text-sm font-normal text-ink shadow-[var(--shadow-lift)] transition-[opacity,translate] duration-100 data-starting-style:-translate-y-1 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none",
        className,
      )}
    />
  );
}

export function SelectItem({ className, children, ...props }: React.ComponentProps<typeof UiSelectItem>) {
  return (
    <UiSelectItem
      {...props}
      className={cx(
        "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 outline-none select-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-sunken data-selected:font-semibold",
        className,
      )}
    >
      {typeof children === "function" ? (
        children
      ) : (
        <>
          <span className="min-w-0 flex-1">{children}</span>
          <SelectItemIndicator aria-hidden className="shrink-0 text-pine">
            <Check className="size-4" />
          </SelectItemIndicator>
        </>
      )}
    </UiSelectItem>
  );
}

export function SelectGroupLabel({ className, ...props }: React.ComponentProps<typeof UiSelectGroupLabel>) {
  return <UiSelectGroupLabel {...props} className={cx("px-2.5 pt-2 pb-1 text-xs font-bold text-mute", className)} />;
}

export function SelectSeparator({ className, ...props }: React.ComponentProps<typeof UiSelectSeparator>) {
  return <UiSelectSeparator {...props} className={cx("my-1 h-px bg-line", className)} />;
}

export { Select, SelectGroup, SelectValue };
