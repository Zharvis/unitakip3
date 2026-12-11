import { Checkbox as UiCheckbox, CheckboxGroup, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Check, Minus } from "lucide-react";
import { cx } from "@/components/ui/cx";

export function Checkbox({ className, ...props }: Omit<React.ComponentProps<typeof UiCheckbox>, "children">) {
  return (
    <UiCheckbox
      {...props}
      className={cx(
        "group inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[0.3125rem] bg-surface text-on-pine shadow-[inset_0_0_0_1.5px_var(--line-strong)] transition-[background-color,box-shadow] data-checked:bg-pine data-checked:shadow-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-indeterminate:bg-pine data-indeterminate:shadow-none",
        className,
      )}
    >
      <CheckboxIndicator aria-hidden className="flex">
        <Check strokeWidth={3} className="size-3 group-data-indeterminate:hidden" />
        <Minus strokeWidth={3} className="hidden size-3 group-data-indeterminate:block" />
      </CheckboxIndicator>
    </UiCheckbox>
  );
}

export { CheckboxGroup };
