import {
  createToaster,
  Toast as UiToast,
  ToastAction as UiToastAction,
  ToastClose as UiToastClose,
  ToastRegion as UiToastRegion,
  ToastTitle as UiToastTitle,
  type Toaster,
} from "@ui-sdk/react/toast";
import { btn } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/**
 * Where a toaster's toasts show: bottom centre of the screen, one over the other. The region spans the
 * width and centres its cards itself, so it drops the `translate: -50%` ui-sdk adds for `align="center"`,
 * which would push it half off the screen. On phones it sits above the floating tab bar.
 */
export function ToastRegion({ className, ...props }: React.ComponentProps<typeof UiToastRegion>) {
  return (
    <UiToastRegion
      side="bottom"
      align="center"
      {...props}
      className={cx(
        "pointer-events-none fixed inset-x-0 top-auto bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-[calc(1.5rem+env(safe-area-inset-bottom))] m-0 block w-auto translate-none max-w-none overflow-visible border-0 bg-transparent p-0 px-4 text-ink print:hidden [&>ol]:grid [&>ol]:justify-items-center",
        className,
      )}
    />
  );
}

/** One toast card. Toasts share one grid cell, so a new one comes in over the one that leaves. */
export function Toast({ className, ...props }: React.ComponentProps<typeof UiToast>) {
  return (
    <UiToast
      {...props}
      className={cx(
        "pointer-events-auto col-start-1 row-start-1 flex max-w-xl min-w-0 items-center gap-2 rounded-[var(--radius-notice)] bg-surface py-1.5 ps-4 pe-1.5 text-sm font-semibold text-ink shadow-[var(--shadow-lift)] transition-[opacity,translate] duration-200 ease-out data-starting-style:translate-y-2 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:data-starting-style:translate-y-0",
        className,
      )}
    />
  );
}

export function ToastTitle({ className, ...props }: React.ComponentProps<typeof UiToastTitle>) {
  return <UiToastTitle {...props} className={cx("min-w-0 py-1", className)} />;
}

export function ToastAction({ className, ...props }: React.ComponentProps<typeof UiToastAction>) {
  return <UiToastAction {...props} className={cx(`${btn.ghost} ms-1 !text-pine`, className)} />;
}

export function ToastClose({ className, ...props }: React.ComponentProps<typeof UiToastClose>) {
  return <UiToastClose {...props} className={cx(`${btn.ghost} !px-1.5`, className)} />;
}

export { createToaster, type Toaster };
