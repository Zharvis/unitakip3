import {
  Drawer,
  DrawerBackdrop as UiDrawerBackdrop,
  DrawerClose,
  DrawerContent as UiDrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import { cx } from "@/components/ui/cx";

/** The scrim behind a drawer. The drawer fades it; a press on it closes the drawer. */
export function DrawerBackdrop({ className, ...props }: React.ComponentProps<typeof UiDrawerBackdrop>) {
  return <UiDrawerBackdrop {...props} className={cx("fixed inset-0 m-0 size-auto max-h-none max-w-none border-0 bg-scrim p-0", className)} />;
}

/**
 * The drawer's panel: a sheet with rounded top corners from the bottom edge (at most 88% of the
 * screen's height), a full-height panel from a side. Give a side panel its width (`sm:max-w-md`).
 * It is a column: put a `min-h-0 flex-1 overflow-y-auto` area inside for content that scrolls. The
 * drawer moves it (`translate`) and handles the drag that closes it.
 */
export function DrawerContent({ className, ...props }: React.ComponentProps<typeof UiDrawerContent>) {
  return (
    <UiDrawerContent
      {...props}
      className={cx(
        "group/drawer flex w-full flex-col overflow-hidden bg-surface text-ink shadow-[var(--shadow-lift)] data-[side=bottom]:max-h-[88dvh] data-[side=bottom]:rounded-t-[var(--radius-room)] data-[side=left]:h-full data-[side=left]:rounded-r-[var(--radius-room)] data-[side=right]:h-full data-[side=right]:rounded-l-[var(--radius-room)]",
        className,
      )}
    />
  );
}

export { Drawer, DrawerClose, DrawerDescription, DrawerTitle, DrawerTrigger };
