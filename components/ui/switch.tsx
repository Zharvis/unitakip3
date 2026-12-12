import { Switch as UiSwitch, SwitchThumb } from "@ui-sdk/react/switch";
import { cx } from "@/components/ui/cx";

export function Switch({ className, ...props }: Omit<React.ComponentProps<typeof UiSwitch>, "children">) {
  return (
    <UiSwitch
      {...props}
      className={cx(
        "inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-sunken transition-colors data-checked:bg-pine data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
    >
      <SwitchThumb className="size-4 translate-x-1 rounded-full bg-surface shadow-sm transition-[translate] data-checked:translate-x-6 motion-reduce:transition-none rtl:-translate-x-1 rtl:data-checked:-translate-x-6" />
    </UiSwitch>
  );
}
