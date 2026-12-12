import { Tabs, TabsList as UiTabsList, TabsPanel, TabsTab as UiTabsTab } from "@ui-sdk/react/tabs";
import { cx } from "@/components/ui/cx";

/** A row of tabs on a sunken pill; the selected one is raised. */
export function TabsList({ className, ...props }: React.ComponentProps<typeof UiTabsList>) {
  return <UiTabsList {...props} className={cx("inline-flex rounded-full bg-sunken p-1", className)} />;
}

export function TabsTab({ className, ...props }: React.ComponentProps<typeof UiTabsTab>) {
  return (
    <UiTabsTab
      {...props}
      className={cx(
        "cursor-pointer rounded-full px-3 py-1 text-sm font-semibold text-mute transition-[background-color,color,box-shadow] hover:text-ink data-disabled:cursor-not-allowed data-disabled:opacity-50 data-selected:bg-surface data-selected:text-ink data-selected:shadow-[var(--shadow-card)]",
        className,
      )}
    />
  );
}

export { Tabs, TabsPanel };
