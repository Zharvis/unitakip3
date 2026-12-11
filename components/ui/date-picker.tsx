import {
  DatePicker,
  DatePickerClear as UiDatePickerClear,
  DatePickerContent as UiDatePickerContent,
  DatePickerHint,
  DatePickerInput as UiDatePickerInput,
  DatePickerPreset as UiDatePickerPreset,
  DatePickerTrigger as UiDatePickerTrigger,
  createDatePickerController,
  type DatePickerValue,
} from "@ui-sdk/react/date-picker";
import { btn, input } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export function DatePickerInput({ className, ...props }: React.ComponentProps<typeof UiDatePickerInput>) {
  return <UiDatePickerInput {...props} className={cx(`${input} w-36 pe-9 tabular-nums`, className)} />;
}

/** The calendar button laid over the input's end edge. Give it an `aria-label` in the app's language. */
export function DatePickerTrigger({ className, ...props }: React.ComponentProps<typeof UiDatePickerTrigger>) {
  return (
    <UiDatePickerTrigger
      {...props}
      className={cx(
        "absolute inset-y-0 end-0 flex cursor-pointer items-center px-2 text-faint transition-colors hover:text-ink data-open:text-pine [&_svg]:size-4",
        className,
      )}
    />
  );
}

export function DatePickerContent({
  className,
  side = "bottom",
  align = "start",
  sideOffset = 6,
  collisionPadding = 8,
  ...props
}: React.ComponentProps<typeof UiDatePickerContent>) {
  return (
    <UiDatePickerContent
      side={side}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      {...props}
      className={cx(
        "w-[19rem] origin-(--transform-origin) rounded-[var(--radius-room)] bg-surface p-3 text-sm text-ink shadow-[var(--shadow-lift)] transition-[opacity,translate] duration-100 outline-none data-ending-style:opacity-0 data-starting-style:-translate-y-1 data-starting-style:opacity-0 motion-reduce:transition-none sm:w-[17.5rem] data-[presentation=sheet]:w-full data-[presentation=sheet]:rounded-b-none",
        className,
      )}
    />
  );
}

export function DatePickerPreset({ className, ...props }: React.ComponentProps<typeof UiDatePickerPreset>) {
  return <UiDatePickerPreset {...props} className={cx(`${btn.ghost} !px-2.5 !py-1 text-pine-link hover:text-pine`, className)} />;
}

export function DatePickerClear({ className, ...props }: React.ComponentProps<typeof UiDatePickerClear>) {
  return <UiDatePickerClear {...props} className={cx(`${btn.ghost} !px-2.5 !py-1 data-empty:hidden`, className)} />;
}

export { DatePicker, DatePickerHint, createDatePickerController };
export type { DatePickerValue };
