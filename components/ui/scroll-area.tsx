import {
  ScrollArea as UiScrollArea,
  ScrollAreaContent,
  ScrollAreaCorner,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
  createScrollAreaController,
} from "@ui-sdk/react/scroll-area";
import { cx } from "@/components/ui/cx";

const scrollbar =
  "flex touch-none p-0.5 opacity-0 transition-opacity duration-150 select-none data-visible:opacity-100 data-[orientation=horizontal]:h-2.5 data-[orientation=vertical]:w-2.5 motion-reduce:transition-none";
const thumb = "flex-1 rounded-full bg-line-strong hover:bg-faint data-dragging:bg-faint";

type Axis = "vertical" | "horizontal" | "both";

const overscroll: Record<Axis, string> = {
  vertical: "overscroll-contain",
  horizontal: "overscroll-x-contain",
  both: "",
};

/**
 * A region that scrolls with the house scrollbars. `className` sizes the box (`min-h-0 flex-1` in a
 * column, or a `max-h-*`); `viewportClassName` styles the scroller, which is the element `viewportRef`,
 * `role`, `aria-label` and `tabIndex` land on; `contentClassName` lays out what scrolls.
 */
export function ScrollArea({
  axis = "vertical",
  className,
  viewportClassName,
  contentClassName,
  viewportRef,
  type = "hover",
  stickToEnd,
  controller,
  children,
  ...viewportProps
}: Omit<React.ComponentProps<typeof ScrollAreaViewport>, "className" | "ref"> &
  Pick<React.ComponentProps<typeof UiScrollArea>, "type" | "stickToEnd" | "controller"> & {
    axis?: Axis;
    className?: string;
    viewportClassName?: string;
    contentClassName?: string;
    viewportRef?: React.Ref<HTMLDivElement>;
  }) {
  return (
    <UiScrollArea type={type} stickToEnd={stickToEnd} controller={controller} className={cx("flex min-h-0 flex-col", className)}>
      <ScrollAreaViewport
        {...viewportProps}
        ref={viewportRef}
        className={cx(`min-h-0 flex-1 ${overscroll[axis]}`, viewportClassName)}
      >
        <ScrollAreaContent className={axis === "vertical" ? contentClassName : cx("min-w-full", contentClassName)}>{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      {axis !== "horizontal" && (
        <ScrollAreaScrollbar orientation="vertical" className={scrollbar}>
          <ScrollAreaThumb className={thumb} />
        </ScrollAreaScrollbar>
      )}
      {axis !== "vertical" && (
        <ScrollAreaScrollbar orientation="horizontal" className={scrollbar}>
          <ScrollAreaThumb className={thumb} />
        </ScrollAreaScrollbar>
      )}
      {axis === "both" && <ScrollAreaCorner />}
    </UiScrollArea>
  );
}

export { createScrollAreaController };
