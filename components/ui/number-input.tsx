import {
  NumberInput,
  NumberInputControl as UiNumberInputControl,
  NumberInputDecrement as UiNumberInputDecrement,
  NumberInputGroup as UiNumberInputGroup,
  NumberInputIncrement as UiNumberInputIncrement,
  createNumberInputController,
} from "@ui-sdk/react/number-input";
import { btn } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export function NumberInputGroup({ className, ...props }: React.ComponentProps<typeof UiNumberInputGroup>) {
  return (
    <UiNumberInputGroup
      {...props}
      className={cx(
        "inline-flex items-center rounded-[0.75rem] bg-surface text-sm text-ink shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-lift)] focus-within:ring-2 focus-within:ring-pine/30 has-user-invalid:ring-2 has-user-invalid:ring-danger/60",
        className,
      )}
    />
  );
}

export function NumberInputControl({ className, ...props }: React.ComponentProps<typeof UiNumberInputControl>) {
  return (
    <UiNumberInputControl
      {...props}
      className={cx("min-w-0 flex-1 bg-transparent px-3 py-1.5 tabular-nums outline-none placeholder:text-faint", className)}
    />
  );
}

/** Give it an `aria-label` in the app's language. */
export function NumberInputDecrement({ className, ...props }: React.ComponentProps<typeof UiNumberInputDecrement>) {
  return <UiNumberInputDecrement {...props} className={cx(`${btn.ghostIcon} size-8 data-disabled:opacity-40`, className)} />;
}

/** Give it an `aria-label` in the app's language. */
export function NumberInputIncrement({ className, ...props }: React.ComponentProps<typeof UiNumberInputIncrement>) {
  return <UiNumberInputIncrement {...props} className={cx(`${btn.ghostIcon} size-8 data-disabled:opacity-40`, className)} />;
}

export { NumberInput, createNumberInputController };
