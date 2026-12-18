import { expect, test } from "vitest";
import { testI18n } from "@/test/i18n";
import { nextSessionText } from "./next-session";

// Friday 2026-12-18, 14:30 in Berlin.
const now = "2026-12-18T13:30:00Z";
const entry = (weekday: number, start_time: string, location = "Music room") => ({ weekday, start_time, location });

test.each([
  ["later today", [entry(5, "18:00:00")], "Today 18:00 · Music room"],
  ["starting right now", [entry(5, "14:30:00")], "Today 14:30 · Music room"],
  ["tomorrow", [entry(6, "10:00:00", "Hall")], "Tomorrow 10:00 · Hall"],
  ["further in the week", [entry(3, "18:00:00")], "Wed 18:00 · Music room"],
  ["the same weekday next week, once today's has started", [entry(5, "09:00:00")], "Fri 09:00 · Music room"],
  [
    "the soonest of several",
    [entry(3, "18:00:00", "A"), entry(1, "08:00:00", "B"), entry(1, "07:00:00", "C"), entry(5, "12:00:00", "D")],
    "Mon 07:00 · C",
  ],
])("a plan's next session %s", (_, entries, text) => {
  expect(nextSessionText(testI18n(), entries, now)).toBe(text);
});

test("a plan without entries has no next session", () => {
  expect(nextSessionText(testI18n(), [], now)).toBeNull();
});
