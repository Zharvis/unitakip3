import { describe, expect, test } from "vitest";
import { dateToLocal, localDayKey, localToDate, localWeekday } from "@/lib/time";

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
});
