import { Radio as UiRadio, RadioGroup, RadioIndicator, createRadioGroupController } from "@ui-sdk/react/radio";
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

/** A radio that is a whole row (a picker's choice): style it with `className`, put its content in `children`, with a `RadioIndicator` for what shows while it is picked. */
export function RadioRow({ className, ...props }: React.ComponentProps<typeof UiRadio>) {
  return <UiRadio {...props} className={cx("cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-pine/40 data-disabled:cursor-not-allowed data-disabled:opacity-50", className)} />;
}

export { RadioGroup, RadioIndicator, createRadioGroupController };
