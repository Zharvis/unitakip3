"use client";

import { useRef } from "react";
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

/**
 * Plain text can't be a tooltip's trigger, which needs a name: it gets a hover tip, for sighted users
 * only. A wrapper without a box carries the tip, so the child stays as it is (it may be a lazy
 * reference from a Server Component, which can't be cloned).
 */
function PlainTip({ label, children }: { label: string; children: React.ReactElement }) {
  const { tipHandlers, tooltip } = useCellTips();
  return (
    <>
      <span className="contents" data-tip={label} data-tip-child="" {...tipHandlers}>
        {children}
      </span>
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

const LAZY = Symbol.for("react.lazy");

/**
 * A hint on one control, in place of a `title`: `<Tip label="Close"><Button>…</Button></Tip>`. It
 * names the control unless `describe` says the control has a name of its own; `truncated` shows it
 * only while the control's text is cut off.
 *
 * Plain text (a `span`, not a control) gets a hover-only tip instead. Tip tells the two apart by the
 * child's tag, which only works when the child was made in a Client Component: a child made in a
 * Server Component reaches the client as a lazy reference, so the server and the client would choose
 * differently and hydration would fail. Server Components say `plain` (or `plain={false}`) instead.
 */
export function Tip({
  label,
  describe,
  truncated,
  side,
  disabled,
  plain,
  children,
}: {
  label: React.ReactNode;
  describe?: boolean;
  truncated?: boolean;
  side?: React.ComponentProps<typeof UiTooltipContent>["side"];
  disabled?: boolean;
  /** Whether the child is plain text rather than a control; required from Server Components. */
  plain?: boolean;
  children: React.ReactElement;
}) {
  const trigger = useRef<HTMLElement>(null);
  if (label === "" || label == null || label === false) return children;
  if (process.env.NODE_ENV !== "production" && plain === undefined && (children as { $$typeof?: symbol }).$$typeof === LAZY) {
    console.error("Tip: a child from a Server Component needs an explicit `plain` prop, or hydration fails.");
  }
  if (plain ?? (typeof children.type === "string" && !CONTROLS.has(children.type))) {
    return <PlainTip label={String(label)}>{children}</PlainTip>;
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
