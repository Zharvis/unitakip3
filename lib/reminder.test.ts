import { describe, expect, it } from "vitest";
import { pushReminderEligible, reminderDue } from "@/lib/reminder";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const firstSeenAt = Date.UTC(2026, 0, 1, 9);

describe("reminderDue", () => {
  it("waits a day after the first visit before the first reminder", () => {
    const state = { firstSeenAt, shown: 0, lastShownAt: null };
    expect(reminderDue(state, firstSeenAt + 23 * HOUR)).toBe(false);
    expect(reminderDue(state, firstSeenAt + DAY)).toBe(true);
  });

  it.each([
    [1, 3],
    [2, 7],
    [3, 14],
    [4, 30],
    [12, 30],
  ])("after %i reminders, waits %i days for the next", (shown, days) => {
    const lastShownAt = firstSeenAt + 60 * DAY;
    const state = { firstSeenAt, shown, lastShownAt };
    expect(reminderDue(state, lastShownAt + days * DAY - HOUR)).toBe(false);
    expect(reminderDue(state, lastShownAt + days * DAY)).toBe(true);
  });
});

describe("pushReminderEligible", () => {
  const installedApp = { runningAsApp: true, configured: true };

  it.each([
    ["reminds in the installed app while permission is undecided", {}, true],
    ["doesn't remind once permission is granted", { permission: "granted" as const }, false],
    ["doesn't remind once permission is denied", { permission: "denied" as const }, false],
    ["doesn't remind in a browser tab", { runningAsApp: false }, false],
    ["doesn't remind when the browser has no Web Push", { permission: "unsupported" as const }, false],
    ["doesn't remind when the server has no push keys", { configured: false }, false],
  ])("%s", (_, change, eligible) => {
    expect(pushReminderEligible({ ...installedApp, permission: "default", ...change })).toBe(eligible);
  });
});
