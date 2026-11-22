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
