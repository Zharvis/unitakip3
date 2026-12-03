"use client";

import { useEffect, useRef } from "react";
import { reminderDue, type ReminderState } from "@/lib/reminder";

/** What a reminder asks for. Each kind keeps its own schedule on this device. */
export type ReminderKind = "install" | "push";

/** How long after the page settles a reminder appears, so it doesn't fight the first paint. */
const REMINDER_DELAY_MS = 3000;

const storageKey = (kind: ReminderKind) => `unitakip.${kind}-reminder`;

function readReminder(kind: ReminderKind): ReminderState | null {
  try {
    const v = JSON.parse(localStorage.getItem(storageKey(kind)) ?? "null");
    return typeof v?.firstSeenAt === "number" && typeof v.shown === "number" ? v : null;
  } catch {
    return null;
  }
}

function writeReminder(kind: ReminderKind, state: ReminderState) {
  try {
    localStorage.setItem(storageKey(kind), JSON.stringify(state));
  } catch {}
}

/**
 * Calls `onRemind` when it's time for a `kind` reminder. While `eligible`, remembers when this
 * browser first saw the app and, when a reminder is due (`reminderDue`), calls `onRemind` after a
 * short delay and counts the reminder as shown.
 */
export function useReminder(kind: ReminderKind, eligible: boolean, onRemind: () => void) {
  const remind = useRef(onRemind);
  useEffect(() => {
    remind.current = onRemind;
  });
  useEffect(() => {
    if (!eligible) return;
    let state = readReminder(kind);
    if (!state) {
      state = { firstSeenAt: Date.now(), shown: 0, lastShownAt: null };
      writeReminder(kind, state);
    }
    if (!reminderDue(state, Date.now())) return;
    const due = state;
    const timer = setTimeout(() => {
      writeReminder(kind, { ...due, shown: due.shown + 1, lastShownAt: Date.now() });
      remind.current();
    }, REMINDER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [kind, eligible]);
}
