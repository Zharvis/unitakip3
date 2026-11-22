"use client";

import { useSyncExternalStore } from "react";

/** What the user picked. `system` follows the operating system's light/dark setting. */
export type ThemeChoice = "light" | "dark" | "system";

export const THEME_CHOICES: readonly ThemeChoice[] = ["light", "dark", "system"];

/** localStorage key; absent means `system`. */
const KEY = "theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * Runs in <head> before first paint: resolves the stored choice to `data-theme="light|dark"` on
 * <html>, and keeps it in step with the OS setting and with changes made in other tabs.
 * Keep the resolution logic in step with `applyTheme` below.
 */
export const THEME_SCRIPT = `(function(){var d=document.documentElement,m=matchMedia("${DARK_QUERY}");function a(){var t;try{t=localStorage.getItem("${KEY}")}catch(e){}d.setAttribute("data-theme",t==="dark"||t==="light"?t:m.matches?"dark":"light")}a();m.addEventListener("change",a);addEventListener("storage",function(e){if(e.key==="${KEY}")a()})})()`;

function readChoice(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

/** Sets `data-theme` on <html> from the stored choice. */
export function applyTheme() {
  const t = readChoice();
  const dark = t === "system" ? window.matchMedia(DARK_QUERY).matches : t === "dark";
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
}

const listeners = new Set<() => void>();

export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Storage blocked: the choice still applies to this page view.
  }
  applyTheme();
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The stored choice; `null` while server rendering, since the server can't know it. */
export function useThemeChoice(): ThemeChoice | null {
  return useSyncExternalStore(subscribe, readChoice, () => null);
}
