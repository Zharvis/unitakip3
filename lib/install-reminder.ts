// When to remind a phone user, browsing in a tab, to install the app.

const DAY = 24 * 60 * 60 * 1000;

/** What this device remembers about install reminders. Times are epoch milliseconds. */
export type InstallReminderState = {
  /** When the app was first opened in this browser. */
  firstSeenAt: number;
  /** How many reminders were shown so far. */
  shown: number;
  /** When the last reminder was shown, or null before the first. */
  lastShownAt: number | null;
};

/** Days to wait after the 1st, 2nd, 3rd... reminder; the last gap repeats. */
const GAPS_IN_DAYS = [3, 7, 14, 30];

/**
 * Whether a reminder is due at `now`: a day after the first visit, then 3, 7 and 14 days after
 * each reminder, then every 30 days.
 */
export function installReminderDue(state: InstallReminderState, now: number): boolean {
  if (state.lastShownAt === null) return now - state.firstSeenAt >= DAY;
  const gap = GAPS_IN_DAYS[Math.min(state.shown, GAPS_IN_DAYS.length) - 1];
  return now - state.lastShownAt >= gap * DAY;
}
