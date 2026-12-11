"use client";

import { useCallback, useState } from "react";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip";

type FocusTip = { text: string; target: HTMLElement; key: number };

/**
 * Keyboard-focus tooltip for the horizontally scrollable Duties tables (`RoundMatrix`,
 * `FairnessPanel`): one shared tooltip, shown under whichever cell `showFocusTip` names. It sits in
 * the top layer, above the scroller's clipping and the modal `DutiesDrawer` the `FairnessPanel` can
 * open in. The cells carry their own `aria-label`, so the tooltip is for sighted keyboard users.
 */
export function useFocusTooltip() {
  const [tip, setTip] = useState<FocusTip | null>(null);

  const showFocusTip = useCallback((target: HTMLElement, text: string) => {
    if (text) setTip((shown) => ({ text, target, key: (shown?.key ?? 0) + 1 }));
  }, []);

  // Keeps the key, so the next cell's tooltip is a new one.
  const clearFocusTip = useCallback(() => setTip((shown) => shown && { ...shown, text: "" }), []);
  const open = tip !== null && tip.text !== "";

  // Keyed per cell: a tooltip closed and reopened in the same moment (Tab from cell to cell) would
  // stay where it was instead of moving to the new cell.
  const tooltip = (
    <Tooltip
      key={tip?.key ?? 0}
      open={open}
      onOpenChange={(next) => {
        if (!next) clearFocusTip();
      }}
    >
      <TooltipContent anchor={open ? tip.target : null}>{tip?.text}</TooltipContent>
    </Tooltip>
  );

  return { showFocusTip, clearFocusTip, tooltip };
}
