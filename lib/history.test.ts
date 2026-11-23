// The History module (lib/history.ts): the one-line summary of an audit entry.
import { describe, expect, test } from "vitest";
import { historySummary, type Names } from "@/lib/history";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";

const i18n = createI18n(localeSettings("en"), en);
const names: Names = {
  student: (id) => `Student ${id}`,
  group: (id) => `Group ${id}`,
  location: (id) => `Location ${id}`,
  season: (id) => `Season ${id}`,
};

describe("historySummary", () => {
  test("a Travel time entry, which has no weekday or times, reads as its duration", () => {
    expect(historySummary("student_travel_time", { student_id: 1, travel_minutes: 45 }, i18n, names)).toBe("45 minutes");
  });

  test("a cleared Travel time reads as a dash", () => {
    expect(historySummary("student_travel_time", { student_id: 1, travel_minutes: null }, i18n, names)).toBe("—");
  });

  test("a Uni plan entry reads as its weekday, times and title", () => {
    expect(
      historySummary(
        "student_schedule_entries",
        { student_id: 1, weekday: 1, start_time: "08:15:00", end_time: "09:45:00", title: "Analysis" },
        i18n,
        names,
      ),
    ).toBe("Monday 08:15–09:45 · Analysis");
  });
});
