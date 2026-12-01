"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type FloatingTip = {
  text: string;
  x: number;
  y: number;
};

const supportsPopover = () => typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover");

/**
 * Lightweight non-clipping keyboard-focus tooltip for the horizontally scrollable Duties tables
 * (`RoundMatrix`, `FairnessPanel`). It is a manual popover, so it sits in the top layer: above the
 * scroller's clipping and above the modal `DutiesDrawer` the `FairnessPanel` can open in, which no
 * z-index can reach. Rendered in place, so inside that drawer it isn't made inert. Without popover
 * support it falls back to a fixed element portalled into <body>.
 */
export function useFocusTooltip() {
  const [tip, setTip] = useState<FloatingTip | null>(null);

  const showFocusTip = useCallback((target: HTMLElement, text: string) => {
    if (!text) return;
    const rect = target.getBoundingClientRect();
    setTip({
      text,
      x: Math.min(window.innerWidth - 16, Math.max(16, rect.left + rect.width / 2)),
      y: rect.bottom + 6,
    });
  }, []);

  const clearFocusTip = useCallback(() => setTip(null), []);

  let tooltip = null;
  if (tip && typeof document !== "undefined") {
    tooltip = supportsPopover() ? <Tip tip={tip} popover /> : createPortal(<Tip tip={tip} />, document.body);
  }

  return { showFocusTip, clearFocusTip, tooltip };
}

function Tip({ tip, popover = false }: { tip: FloatingTip; popover?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (popover && el && !el.matches(":popover-open")) el.showPopover();
  });

  return (
    <div
      ref={ref}
      role="tooltip"
      popover={popover ? "manual" : undefined}
      style={{ left: tip.x, top: tip.y }}
      className="pointer-events-none fixed inset-auto z-50 m-0 max-w-xs -translate-x-1/2 overflow-visible rounded-xl border-0 bg-ink-strong px-2.5 py-1 text-xs font-semibold text-surface shadow-[var(--shadow-lift)]"
    >
      {tip.text}
    </div>
  );
}
