// When to remind the user to install the app or to turn on notifications.

const DAY = 24 * 60 * 60 * 1000;

/** What this device remembers about one kind of reminder. Times are epoch milliseconds. */
export type ReminderState = {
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
export function reminderDue(state: ReminderState, now: number): boolean {
  if (state.lastShownAt === null) return now - state.firstSeenAt >= DAY;
  const gap = GAPS_IN_DAYS[Math.min(state.shown, GAPS_IN_DAYS.length) - 1];
  return now - state.lastShownAt >= gap * DAY;
}

/** What decides whether to remind the user to turn on notifications on this device. */
export type PushReminderContext = {
  /** Opened as the installed app, not in a browser tab. */
  runningAsApp: boolean;
  /** The server has VAPID keys, so subscribing can work. */
  configured: boolean;
  /** The notification permission, or `unsupported` when this browser has no Web Push. */
  permission: NotificationPermission | "unsupported";
};

/** Whether to remind the user to turn on notifications. */
export function pushReminderEligible(ctx: PushReminderContext): boolean {
  return ctx.runningAsApp && ctx.configured && ctx.permission === "default";
}
