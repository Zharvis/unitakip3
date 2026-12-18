"use client";

import { useEffect } from "react";

/**
 * Scrolls its target into view when the URL hash names it. For sections that stream in after
 * the browser's own jump to the hash has already happened (and found nothing).
 */
export function ScrollToHash({ id }: { id: string }) {
  useEffect(() => {
    if (window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView();
  }, [id]);
  return null;
}

/**
 * Scrolls its target to the top of the view when it mounts, unless it is already fully in view or
 * the URL names another place (a hash). Give the target a `scroll-mt-*` to clear sticky bars.
 */
export function ScrollIntoViewOnOpen({ id }: { id: string }) {
  useEffect(() => {
    const el = document.getElementById(id);
    if (!el || window.location.hash) return;
    const { top, bottom } = el.getBoundingClientRect();
    if (top >= 0 && bottom <= window.innerHeight) return;
    el.scrollIntoView({ block: "start" });
  }, [id]);
  return null;
}
