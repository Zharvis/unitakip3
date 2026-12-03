"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { installReminderDue, type InstallReminderState } from "@/lib/install-reminder";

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

/** Shows Chromium's install dialog. Each prompt event works once, so it's dropped afterwards. */
export async function promptInstall() {
  const event = deferred;
  if (!event) return;
  deferred = null;
  emit();
  await event.prompt();
  await event.userChoice;
}

const REMINDER_KEY = "unitakip.install-reminder";
/** How long after the page settles the reminder appears, so it doesn't fight the first paint. */
const REMINDER_DELAY_MS = 3000;

function readReminder(): InstallReminderState | null {
  try {
    const v = JSON.parse(localStorage.getItem(REMINDER_KEY) ?? "null");
    return typeof v?.firstSeenAt === "number" && typeof v.shown === "number" ? v : null;
  } catch {
    return null;
  }
}

function writeReminder(state: InstallReminderState) {
  try {
    localStorage.setItem(REMINDER_KEY, JSON.stringify(state));
  } catch {}
}

/**
 * Calls `onRemind` when it's time to remind the user to install the app. While `eligible`,
 * remembers when this browser first saw the app and, when a reminder is due
 * (`installReminderDue`), calls `onRemind` after a short delay and counts the reminder as shown.
 */
export function useInstallReminder(eligible: boolean, onRemind: () => void) {
  const remind = useRef(onRemind);
  useEffect(() => {
    remind.current = onRemind;
  });
  useEffect(() => {
    if (!eligible) return;
    let state = readReminder();
    if (!state) {
      state = { firstSeenAt: Date.now(), shown: 0, lastShownAt: null };
      writeReminder(state);
    }
    if (!installReminderDue(state, Date.now())) return;
    const due = state;
    const timer = setTimeout(() => {
      writeReminder({ ...due, shown: due.shown + 1, lastShownAt: Date.now() });
      remind.current();
    }, REMINDER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [eligible]);
}
