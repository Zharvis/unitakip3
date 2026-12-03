"use client";

import { useSyncExternalStore } from "react";

/** Chromium's install event; not in the DOM typings. */
type BeforeInstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/**
 * How this browser can install the app right now:
 * - `prompt`: Chromium offered an install prompt we can show from our own button.
 * - `ios`: iOS has no prompt; the user adds it from the Share sheet.
 * - `none`: already installed, running as the app, or the browser can't install it.
 */
export type InstallMode = "prompt" | "ios" | "none";

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

// Registered when this module loads, not when a component mounts, so an early event isn't missed.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    // Keep the browser's own mini-infobar from appearing; the account menu offers install instead.
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    emit();
  });
}

function runningAsApp() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iPhone, iPod, or iPad (which reports itself as a touch Mac). */
function isIOS() {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

function getMode(): InstallMode {
  if (runningAsApp()) return "none";
  if (deferred) return "prompt";
  return isIOS() ? "ios" : "none";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useInstallMode(): InstallMode {
  return useSyncExternalStore(subscribe, getMode, () => "none");
}

/** Whether the page is open as the installed app rather than in a browser tab. */
export function useRunningAsApp(): boolean {
  return useSyncExternalStore(subscribe, runningAsApp, () => false);
}

/** Shows Chromium's install dialog. Each prompt event works once, so it's dropped afterwards. */
export async function promptInstall() {
  const event = deferred;
  if (!event) return;
  deferred = null;
  emit();
  await event.prompt();
  await event.userChoice;
}
