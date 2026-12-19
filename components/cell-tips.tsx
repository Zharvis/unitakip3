"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip";

const HOVER_DELAY = 600;

type Shown = { text: string; target: HTMLElement; from: "hover" | "focus"; key: number };

/**
 * The box a `[data-tip]` element's tip points at: its first child when it says `data-tip-child` (a
 * `display: contents` wrapper, which has no box of its own), else itself.
 */
function anchorOf(el: HTMLElement): HTMLElement {
  const child = el.hasAttribute("data-tip-child") ? el.firstElementChild : null;
  return child instanceof HTMLElement ? child : el;
}

/** The `[data-tip]` element an event came from inside `root`, unless it has no text or isn't cut off. */
function tipTarget(target: EventTarget | null, root: Element): HTMLElement | null {
  const el = target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null;
  if (!el || !root.contains(el) || !el.dataset.tip) return null;
  const box = anchorOf(el);
  if (el.hasAttribute("data-tip-overflow") && box.scrollWidth <= box.clientWidth && box.scrollHeight <= box.clientHeight) {
    return null;
  }
  return el;
}

/**
 * One shared tooltip for a dense table or list, in place of a `title` on each cell: put
 * `data-tip="…"` on any element inside (`data-tip-overflow` too to show it only while its text is
 * cut off) and spread `tipHandlers` on the container. A `display: contents` wrapper with `data-tip`
 * and `data-tip-child` puts the tip on its first child, for a child it can't add attributes to. It opens on hover after a delay and at once
 * on focus, in the top layer. It's for sighted users only: each cell keeps its own name.
 */
export function useCellTips() {
  const [shown, setShown] = useState<Shown | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hovered = useRef<HTMLElement | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const show = useCallback((target: HTMLElement, from: Shown["from"]) => {
    clearTimeout(timer.current);
    setShown((prev) => ({ text: target.dataset.tip ?? "", target: anchorOf(target), from, key: (prev?.key ?? 0) + 1 }));
  }, []);

  const hide = useCallback((from?: Shown["from"]) => {
    clearTimeout(timer.current);
    setShown((prev) => (prev && prev.text && (!from || prev.from === from) ? { ...prev, text: "" } : prev));
  }, []);

  const clearTips = useCallback(() => {
    hovered.current = null;
    hide();
  }, [hide]);

  const open = shown !== null && shown.text !== "";

  const tipHandlers = {
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      const el = tipTarget(e.target, e.currentTarget);
      if (el) show(el, "focus");
      else hide("focus");
    },
    onBlur: () => hide("focus"),
    onPointerOver: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === "touch") return;
      const el = tipTarget(e.target, e.currentTarget);
      if (el === hovered.current) return;
      hovered.current = el;
      clearTimeout(timer.current);
      if (!el) {
        hide("hover");
      } else if (open) {
        show(el, "hover");
      } else {
        timer.current = setTimeout(() => show(el, "hover"), HOVER_DELAY);
      }
    },
    onPointerLeave: () => {
      hovered.current = null;
      hide("hover");
    },
  };

  // Keyed per cell: a tooltip closed and reopened in the same moment (Tab from cell to cell) would
  // stay where it was instead of moving to the new cell.
  const tooltip = (
    <Tooltip
      key={shown?.key ?? 0}
      open={open}
      onOpenChange={(next) => {
        // ui-sdk asks again before React re-renders when another tooltip takes over; answer at once.
        if (!next) flushSync(() => hide());
      }}
    >
      <TooltipContent anchor={open ? shown.target : null} className="whitespace-pre-line">{shown?.text}</TooltipContent>
    </Tooltip>
  );

  return { tipHandlers, clearTips, tooltip };
}
