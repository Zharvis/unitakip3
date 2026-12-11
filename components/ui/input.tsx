import { Input as UiInput, InputClear, InputGroup } from "@ui-sdk/react/input";
import { Textarea as UiTextarea } from "@ui-sdk/react/textarea";
import { input } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/** `unstyled` drops the house field look, for an input whose owner styles it whole. */
export function Input({ className, unstyled, ...props }: React.ComponentProps<typeof UiInput> & { unstyled?: boolean }) {
  return <UiInput {...props} className={unstyled ? className : cx(input, className)} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<typeof UiTextarea>) {
  return <UiTextarea {...props} className={cx(input, className)} />;
}

export { InputClear, InputGroup };
