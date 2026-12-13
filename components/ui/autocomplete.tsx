import {
  Autocomplete,
  AutocompleteClear,
  AutocompleteContent as UiAutocompleteContent,
  AutocompleteEmpty,
  AutocompleteGroup,
  AutocompleteGroupLabel as UiAutocompleteGroupLabel,
  AutocompleteInput as UiAutocompleteInput,
  AutocompleteItem as UiAutocompleteItem,
  AutocompleteList as UiAutocompleteList,
} from "@ui-sdk/react/autocomplete";
import { input } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/** The text field, in the house field style; `unstyled` drops it, for a field inside a pill of its own. */
export function AutocompleteInput({
  className,
  unstyled,
  ...props
}: React.ComponentProps<typeof UiAutocompleteInput> & { unstyled?: boolean }) {
  return <UiAutocompleteInput {...props} className={unstyled ? className : cx(input, className)} />;
}

/** The suggestions, as wide as what they hang from (the field, or `anchor`). */
export function AutocompleteContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof UiAutocompleteContent>) {
  return (
    <UiAutocompleteContent
      sideOffset={sideOffset}
      {...props}
      className={cx(
        "max-h-(--available-height) w-(--anchor-width) overflow-y-auto overscroll-contain rounded-2xl border-0 bg-surface p-1.5 text-sm font-normal text-ink shadow-[var(--shadow-card)]",
        className,
      )}
    />
  );
}

export function AutocompleteList({ className, ...props }: React.ComponentProps<typeof UiAutocompleteList>) {
  return <UiAutocompleteList {...props} className={cx("flex flex-col gap-0.5", className)} />;
}

export function AutocompleteItem({ className, ...props }: React.ComponentProps<typeof UiAutocompleteItem>) {
  return (
    <UiAutocompleteItem
      {...props}
      className={cx(
        "cursor-pointer truncate rounded-xl px-3 py-1.5 transition-colors outline-none select-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-pine-soft/70",
        className,
      )}
    />
  );
}

/** The name of a group of suggestions. */
export function AutocompleteGroupLabel({ className, ...props }: React.ComponentProps<typeof UiAutocompleteGroupLabel>) {
  return <UiAutocompleteGroupLabel {...props} className={cx("px-3 pt-1.5 pb-0.5 text-[0.6875rem] font-bold text-mute", className)} />;
}

export { Autocomplete, AutocompleteClear, AutocompleteEmpty, AutocompleteGroup };
