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

  it("waits three days after the first reminder", () => {
    const lastShownAt = firstSeenAt + 5 * DAY;
    const state = { firstSeenAt, shown: 1, lastShownAt };
    expect(reminderDue(state, lastShownAt + 3 * DAY - HOUR)).toBe(false);
    expect(reminderDue(state, lastShownAt + 3 * DAY)).toBe(true);
  });

  it.each([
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

  it("reminds in the installed app while permission is undecided", () => {
    expect(pushReminderEligible({ ...installedApp, permission: "default" })).toBe(true);
  });

  it.each(["granted", "denied"] as const)("doesn't remind once permission is %s", (permission) => {
    expect(pushReminderEligible({ ...installedApp, permission })).toBe(false);
  });

  it.each([
    ["in a browser tab", { runningAsApp: false }],
    ["when the browser has no Web Push", { permission: "unsupported" as const }],
    ["when the server has no push keys", { configured: false }],
  ])("doesn't remind %s", (_, missing) => {
    expect(pushReminderEligible({ ...installedApp, permission: "default", ...missing })).toBe(false);
  });
});
