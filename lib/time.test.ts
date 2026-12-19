import { describe, expect, test } from "vitest";
import { dateToLocal, dayWeekday, elapsed, localDayKey, localToDate, localWeekday, nextDayKey, shiftDayKey } from "@/lib/time";

// The facility is in Germany: local time is always Berlin time (CET in winter, CEST in summer).
describe("facility-local time is Berlin time", () => {
  test("a winter wall time is UTC+1", () => {
    expect(localToDate("2026-11-23T08:00").toISOString()).toBe("2026-11-23T07:00:00.000Z");
    expect(dateToLocal(new Date("2026-11-23T07:00:00Z"))).toBe("2026-11-23T08:00");
  });

  test("a summer wall time is UTC+2", () => {
    expect(localToDate("2026-07-01T08:00").toISOString()).toBe("2026-07-01T06:00:00.000Z");
    expect(dateToLocal(new Date("2026-07-01T06:00:00Z"))).toBe("2026-07-01T08:00");
  });

  test("the local day and weekday turn over at Berlin midnight, not UTC midnight", () => {
    // Sunday 23:30 UTC is already Monday 00:30 in Berlin.
    expect(localDayKey("2026-11-22T23:30:00Z")).toBe("2026-11-23");
    expect(localWeekday("2026-11-22T23:30:00Z")).toBe(1);
  });

  test("shifts day keys across month/leap-year boundaries and computes ISO weekdays", () => {
    expect(nextDayKey("2026-12-31")).toBe("2027-01-01");
    expect(shiftDayKey("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDayKey("2024-03-01", -1)).toBe("2024-02-29");
    expect(dayWeekday("2026-12-07")).toBe(1);
    expect(dayWeekday("2026-12-06")).toBe(7);
  });
});

describe("elapsed", () => {
  const now = new Date("2026-12-19T12:00:00Z");
  test.each([
    ["2026-12-19T11:59:30Z", { unit: "now", n: 0 }],
    ["2026-12-19T12:00:20Z", { unit: "now", n: 0 }],
    ["2026-12-19T11:55:00Z", { unit: "minutes", n: 5 }],
    ["2026-12-19T11:00:01Z", { unit: "minutes", n: 59 }],
    ["2026-12-19T09:00:00Z", { unit: "hours", n: 3 }],
    ["2026-12-17T12:00:00Z", { unit: "days", n: 2 }],
    ["2026-12-12T12:00:00Z", null],
    ["2026-12-19T13:00:00Z", null],
  ])("%s is %o before now", (iso, expected) => {
    expect(elapsed(iso, now)).toEqual(expected);
  });
});
