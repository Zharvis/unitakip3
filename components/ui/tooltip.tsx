"use client";

import { cloneElement, useRef } from "react";
import { useCellTips } from "@/components/cell-tips";
import {
  createTooltipController,
  Tooltip,
  TooltipContent as UiTooltipContent,
  TooltipTrigger,
} from "@ui-sdk/react/tooltip";
import { cx } from "@/components/ui/cx";

/** The hint itself: plain text on the dark chip, under its trigger unless `side` says otherwise. */
export function TooltipContent<Payload = unknown>({
  className,
  side = "bottom",
  sideOffset = 6,
  collisionPadding = 16,
  ...props
}: React.ComponentProps<typeof UiTooltipContent<Payload>>) {
  return (
    <UiTooltipContent<Payload>
      side={side}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      {...props}
      className={cx(
        "pointer-events-none max-w-xs overflow-visible rounded-xl border-0 bg-ink-strong px-2.5 py-1 text-xs font-semibold text-surface shadow-[var(--shadow-lift)]",
        className,
      )}
    />
  );
}

export { createTooltipController, Tooltip, TooltipTrigger };

const CONTROLS = new Set(["a", "button", "input", "select", "textarea", "summary"]);

/** Plain text can't be a tooltip's trigger, which needs a name: it gets a hover tip, for sighted users only. */
function PlainTip({ label, children }: { label: string; children: React.ReactElement<Record<string, unknown>> }) {
  const { tipHandlers, tooltip } = useCellTips();
  return (
    <>
      {cloneElement(children, { ...tipHandlers, "data-tip": label })}
      {tooltip}
    </>
  );
}

/** Whether the element's text, or a clamped line inside it, is cut off. */
function overflows(el: HTMLElement) {
  return [el, ...el.querySelectorAll<HTMLElement>("span, p")].some(
    (n) => n.scrollWidth > n.clientWidth || n.scrollHeight > n.clientHeight,
  );
}

/**
 * A hint on one control, in place of a `title`: `<Tip label="Close"><Button>…</Button></Tip>`. It
 * names the control unless `describe` says the control has a name of its own; `truncated` shows it
 * only while the control's text is cut off.
 */
export function Tip({
  label,
  describe,
  truncated,
  side,
  disabled,
  children,
}: {
  label: React.ReactNode;
  describe?: boolean;
  truncated?: boolean;
  side?: React.ComponentProps<typeof UiTooltipContent>["side"];
  disabled?: boolean;
  children: React.ReactElement;
}) {
  const trigger = useRef<HTMLElement>(null);
  if (label === "" || label == null || label === false) return children;
  if (typeof children.type === "string" && !CONTROLS.has(children.type)) {
    return <PlainTip label={String(label)}>{children as React.ReactElement<Record<string, unknown>>}</PlainTip>;
  }
  return (
    <Tooltip
      type={describe ? "description" : "label"}
      disabled={disabled}
      onOpenChange={(open, details) => {
        const el = trigger.current;
        if (open && truncated && el && !overflows(el)) details.cancel();
      }}
    >
      <TooltipTrigger ref={trigger as React.Ref<HTMLButtonElement>} render={children} />
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}
