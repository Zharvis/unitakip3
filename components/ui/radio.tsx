import { Radio as UiRadio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { cx } from "@/components/ui/cx";

export function Radio({ className, ...props }: Omit<React.ComponentProps<typeof UiRadio>, "children">) {
  return (
    <UiRadio
      {...props}
      className={cx(
        "inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface shadow-[inset_0_0_0_1.5px_var(--line-strong)] transition-[background-color,box-shadow] data-checked:bg-pine data-checked:shadow-none data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
    >
      <RadioIndicator aria-hidden className="size-1.5 rounded-full bg-on-pine" />
    </UiRadio>
  );
}

export { RadioGroup };
