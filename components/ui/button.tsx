import { Button as UiButton, type ButtonProps as UiButtonProps } from "@ui-sdk/react/button";
import { btn } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export type ButtonVariant = keyof typeof btn;
export type ButtonProps = UiButtonProps & {
  /** One of the house looks; leave it out for a button styled by `className` alone. */
  variant?: ButtonVariant;
};

export function Button({ variant, className, ...props }: ButtonProps) {
  return <UiButton {...props} className={variant ? cx(btn[variant], className) : className} />;
}
