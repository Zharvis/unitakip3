import { describe, expect, test } from "vitest";
import { shownWeek, weekInstant } from "@/modules/schedules/my-week";
import { dateToLocal, localToDate } from "@/lib/time";

describe("the shown week, from the URL", () => {
  test("is next week only for ?week=next", () => {
    expect(shownWeek("next")).toBe("next");
    expect(shownWeek(["next", "this"])).toBe("next");
  });

  test("falls back to this week when missing or unknown", () => {
    for (const value of [undefined, "", "this", "last", "NEXT", ["prev"]]) {
      expect(shownWeek(value)).toBe("this");
    }
  });
});

describe("the instant whose week is shown", () => {
  test("this week is now", () => {
    const now = localToDate("2026-11-22T21:00");
    expect(weekInstant(now, "this")).toBe(now);
  });

  test("next week starts at the facility-local Monday midnight after this week", () => {
    // Monday, Wednesday and Sunday evening of the week of 16 November.
    for (const local of ["2026-11-16T00:00", "2026-11-18T13:00", "2026-11-22T23:59"]) {
      expect(dateToLocal(weekInstant(localToDate(local), "next"))).toBe("2026-11-23T00:00");
    }
  });

  test("across a year boundary", () => {
    expect(dateToLocal(weekInstant(localToDate("2026-12-31T10:00"), "next"))).toBe("2027-01-04T00:00");
  });

  test("across a daylight-saving change", () => {
    // Clocks go back on Sunday 25 October 2026 and forward on Sunday 28 March 2027.
    expect(dateToLocal(weekInstant(localToDate("2026-10-25T22:00"), "next"))).toBe("2026-10-26T00:00");
    expect(dateToLocal(weekInstant(localToDate("2027-03-28T22:00"), "next"))).toBe("2027-03-29T00:00");
  });
});
