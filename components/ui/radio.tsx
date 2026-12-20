import { Radio as UiRadio, RadioGroup, RadioIndicator, createRadioGroupController } from "@ui-sdk/react/radio";
import { cx } from "@/components/ui/cx";

/**
 * The radio's look: a ring, filled with a dot while checked. Put it inside a radio that has the
 * `group` class (`Radio` does; a `RadioRow` adds it), which it follows.
 */
export function RadioMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-surface shadow-[inset_0_0_0_1.5px_var(--line-strong)] transition-[background-color,box-shadow] group-data-checked:bg-pine group-data-checked:shadow-none ${className ?? ""}`}
    >
      <RadioIndicator className="size-1.5 rounded-full bg-on-pine" />
    </span>
  );
}

export function Radio({ className, ...props }: Omit<React.ComponentProps<typeof UiRadio>, "children">) {
  return (
    <UiRadio
      {...props}
      className={cx(
        "group inline-flex shrink-0 cursor-pointer rounded-full data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
    >
      <RadioMark />
    </UiRadio>
  );
}

/** A radio that is a whole row (a picker's choice): style it with `className`, put its content in `children`, with a `RadioMark` (give it the `group` class) or a `RadioIndicator` for what shows while it is picked. */
export function RadioRow({ className, ...props }: React.ComponentProps<typeof UiRadio>) {
  return <UiRadio {...props} className={cx("cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-pine/40 data-disabled:cursor-not-allowed data-disabled:opacity-50", className)} />;
}

export { RadioGroup, RadioIndicator, createRadioGroupController };
