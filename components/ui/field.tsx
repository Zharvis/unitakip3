import {
  Field as UiField,
  FieldDescription as UiFieldDescription,
  FieldError as UiFieldError,
  FieldLabel as UiFieldLabel,
  FieldLegend,
  FieldSet,
  useFieldControl,
} from "@ui-sdk/react/field";
import { cx } from "@/components/ui/cx";
import { FIELD_ERROR_CLASS } from "@/components/ui/field-error-class";
import { FieldRequiredError } from "@/components/ui/field-required-error";

/**
 * A control with its label above it, then its description and error. A required control left
 * empty shows "This field is required." below it after a submit, never the browser's bubble.
 */
export function Field({ className, children, ...props }: React.ComponentProps<typeof UiField>) {
  return (
    <UiField {...props} className={cx("flex min-w-0 flex-col gap-1", className)}>
      {typeof children === "function" ? (
        (state) => (
          <>
            {children(state)}
            <FieldRequiredError />
          </>
        )
      ) : (
        <>
          {children}
          <FieldRequiredError />
        </>
      )}
    </UiField>
  );
}

export function FieldLabel({ className, ...props }: React.ComponentProps<typeof UiFieldLabel>) {
  return <UiFieldLabel {...props} className={cx("text-xs font-bold text-mute", className)} />;
}

export function FieldDescription({ className, ...props }: React.ComponentProps<typeof UiFieldDescription>) {
  return <UiFieldDescription {...props} className={cx("text-xs font-normal text-mute", className)} />;
}

export function FieldError({ className, ...props }: React.ComponentProps<typeof UiFieldError>) {
  return <UiFieldError {...props} className={cx(FIELD_ERROR_CLASS, className)} />;
}

export { FieldLegend, FieldSet, useFieldControl };
