import { describe, expect, it } from "vitest";
import { installReminderDue } from "@/lib/install-reminder";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const firstSeenAt = Date.UTC(2026, 0, 1, 9);

describe("installReminderDue", () => {
  it("waits a day after the first visit before the first reminder", () => {
    const state = { firstSeenAt, shown: 0, lastShownAt: null };
    expect(installReminderDue(state, firstSeenAt + 23 * HOUR)).toBe(false);
    expect(installReminderDue(state, firstSeenAt + DAY)).toBe(true);
  });

  it("waits three days after the first reminder", () => {
    const lastShownAt = firstSeenAt + 5 * DAY;
    const state = { firstSeenAt, shown: 1, lastShownAt };
    expect(installReminderDue(state, lastShownAt + 3 * DAY - HOUR)).toBe(false);
    expect(installReminderDue(state, lastShownAt + 3 * DAY)).toBe(true);
  });

  it.each([
    [2, 7],
    [3, 14],
    [4, 30],
    [12, 30],
  ])("after %i reminders, waits %i days for the next", (shown, days) => {
    const lastShownAt = firstSeenAt + 60 * DAY;
    const state = { firstSeenAt, shown, lastShownAt };
    expect(installReminderDue(state, lastShownAt + days * DAY - HOUR)).toBe(false);
    expect(installReminderDue(state, lastShownAt + days * DAY)).toBe(true);
  });
});
