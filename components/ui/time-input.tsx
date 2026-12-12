import { TimeInput as UiTimeInput, TimeInputSegment, createTimeInputController } from "@ui-sdk/react/time-input";
import { cx } from "@/components/ui/cx";

const field =
  "inline-flex cursor-text items-center rounded-[0.75rem] bg-surface px-3 py-1.5 text-sm text-ink tabular-nums shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-lift)] focus-within:ring-2 focus-within:ring-pine/30 data-invalid:ring-2 data-invalid:ring-danger/60";

const segment =
  "field-sizing-content min-w-[2ch] rounded-[0.25rem] bg-transparent text-center caret-transparent outline-none focus:bg-pine-soft focus:text-pine data-empty:text-faint data-[type=literal]:px-px data-[type=literal]:text-faint";

/** `unstyled` drops the field box, for a time input inside a control that draws its own. */
export function TimeInput({
  className,
  unstyled,
  children,
  ...props
}: React.ComponentProps<typeof UiTimeInput> & { unstyled?: boolean }) {
  return (
    <UiTimeInput {...props} className={unstyled ? className : cx(field, className)}>
      {children ??
        (({ segments }) =>
          segments.map((s) => <TimeInputSegment key={s.key} segment={s} className={segment} />))}
    </UiTimeInput>
  );
}

export { TimeInputSegment, createTimeInputController };
