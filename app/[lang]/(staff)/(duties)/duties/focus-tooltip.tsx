"use client";

import { useCallback, useState } from "react";
import { createPortal } from "react-dom";

type FloatingTip = {
  text: string;
  x: number;
  y: number;
};

/**
 * Lightweight non-clipping keyboard-focus tooltip rendered via portal so focus hints inside
 * horizontally scrollable Duties tables (`RoundMatrix`, `FairnessPanel`) never clip.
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

  const tooltip =
    tip && typeof document !== "undefined"
      ? createPortal(
          <div
            role="tooltip"
            style={{ left: tip.x, top: tip.y }}
            className="pointer-events-none fixed z-50 max-w-xs -translate-x-1/2 rounded-xl bg-ink-strong px-2.5 py-1 text-xs font-semibold text-surface shadow-[var(--shadow-lift)]"
          >
            {tip.text}
          </div>,
          document.body,
        )
      : null;

  return { showFocusTip, clearFocusTip, tooltip };
}
