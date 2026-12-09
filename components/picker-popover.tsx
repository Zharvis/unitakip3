"use client";

// Shared mechanics of the field pickers (<DateInput>'s calendar, <TimeInput>'s clock): a native
// `popover="auto"` in the top layer, so it sits above dialogs and drawers, anchored to its field
// with CSS Anchor Positioning (`.picker-popover` in globals.css) and a fixed-position fallback for
// browsers without it. Escape and a pick hand focus back to the field; tabbing out closes it.

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";

const supportsAnchor = () =>
  typeof CSS !== "undefined" &&
  CSS.supports("position-area", "block-end span-inline-end") &&
  CSS.supports("anchor-name", "--a") &&
  CSS.supports("position-anchor", "--a");

export type PickerAnchor = {
  /** The popover's id, the trigger's `popoverTarget`. */
  id: string;
  /** CSS anchor name set on the field the popover hangs from. */
  anchorName: string;
  /** The same field, for the fixed-position fallback. */
  anchorRef: React.RefObject<HTMLElement | null>;
  /** Called after the popover closes by pick or Escape, to return focus to the field. */
  onDone: () => void;
  onOpenChange?: (open: boolean) => void;
};

export function usePickerPopover({
  id,
  anchorName,
  anchorRef,
  onDone,
  onOpenChange,
  onOpen,
  label,
}: PickerAnchor & {
  /** Runs as the popover opens: reset the picker's view to the field's value. */
  onOpen: () => void;
  label: string;
}) {
  const { settings } = useI18n();
  const isRtl = settings.dir === "rtl";
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const position = useCallback(() => {
    const anchor = anchorRef.current;
    const pop = popoverRef.current;
    if (!anchor || !pop || supportsAnchor()) return;
    const rect = anchor.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    let left = isRtl ? rect.right - popRect.width : rect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - popRect.width - margin));
    let top = rect.bottom + gap;
    if (top + popRect.height > window.innerHeight - margin && rect.top - gap - popRect.height >= margin) {
      top = rect.top - gap - popRect.height;
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }, [anchorRef, isRtl]);

  const close = useCallback(
    (returnFocus: boolean) => {
      const pop = popoverRef.current;
      try {
        if (pop?.matches(":popover-open")) pop.hidePopover();
      } catch {
        // Already closed.
      }
      if (returnFocus) onDone();
    },
    [onDone],
  );

  const latest = useRef({ onOpen, onOpenChange });
  useEffect(() => {
    latest.current = { onOpen, onOpenChange };
  });
  useEffect(() => {
    const pop = popoverRef.current;
    if (!pop) return;
    const onToggle = (e: Event) => {
      const isOpen = (e as ToggleEvent).newState === "open";
      setOpen(isOpen);
      latest.current.onOpenChange?.(isOpen);
      if (isOpen) latest.current.onOpen();
    };
    pop.addEventListener("toggle", onToggle);
    return () => pop.removeEventListener("toggle", onToggle);
  }, []);

  useEffect(() => {
    if (!open) return;
    position();
    const onReposition = () => position();
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, position]);

  const props = {
    ref: popoverRef,
    id,
    popover: "auto" as const,
    role: "dialog",
    "aria-label": label,
    style: { positionAnchor: anchorName } as React.CSSProperties,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }
    },
    // Inside a <label>, a click on the panel's empty space would otherwise focus the field.
    onClick: (e: React.MouseEvent) => {
      if (!(e.target as Element).closest("button")) e.preventDefault();
    },
    onBlur: (e: React.FocusEvent) => {
      if (open && e.relatedTarget && !popoverRef.current?.contains(e.relatedTarget as Node)) close(false);
    },
  };

  return { open, close, props };
}

/** Panel styling shared by the pickers; `width` sets the panel's size. */
export const pickerPanel =
  "picker-popover rounded-[var(--radius-room)] border-0 bg-surface p-3 text-sm font-normal text-ink shadow-[var(--shadow-lift)]";
