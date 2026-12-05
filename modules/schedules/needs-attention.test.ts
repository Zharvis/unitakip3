import { describe, expect, it } from "vitest";
import { isOutOfDate, lacksUniPlan } from "@/modules/schedules/needs-attention";

describe("lacksUniPlan", () => {
  it("reads an empty Uni plan as none on file, also after a rejected, withdrawn or pending submission", () => {
    expect(lacksUniPlan(0, null)).toBe(true);
    expect(lacksUniPlan(0, "rejected")).toBe(true);
    expect(lacksUniPlan(0, "withdrawn")).toBe(true);
    expect(lacksUniPlan(0, "pending")).toBe(true);
  });

  it("doesn't for a Uni plan with entries, or an empty one staff confirmed from an empty submission", () => {
    expect(lacksUniPlan(4, null)).toBe(false);
    expect(lacksUniPlan(0, "confirmed")).toBe(false);
  });
});

describe("isOutOfDate", () => {
  it("flags nothing while no date is set, even a plan that was never entered", () => {
    expect(isOutOfDate(null, null, true)).toBe(false);
    expect(isOutOfDate(null, "2020-01-01T10:00:00Z", true)).toBe(false);
  });

  it("flags a plan that was never entered once a date is set", () => {
    expect(isOutOfDate("2026-10-01", null, true)).toBe(true);
  });

  it("flags a plan last changed on an earlier day, not one changed on or after the day", () => {
    expect(isOutOfDate("2026-10-01", "2026-09-15T12:00:00Z", true)).toBe(true);
    expect(isOutOfDate("2026-10-01", "2026-10-01T12:00:00Z", true)).toBe(false);
    expect(isOutOfDate("2026-10-01", "2026-11-02T08:00:00Z", true)).toBe(false);
  });

  it("starts the day at midnight in facility time, not UTC", () => {
    // 1 October 00:00 in Berlin (summer time) is 30 September 22:00 UTC.
    expect(isOutOfDate("2026-10-01", "2026-09-30T21:59:59Z", true)).toBe(true);
    expect(isOutOfDate("2026-10-01", "2026-09-30T22:00:00Z", true)).toBe(false);
    // 1 March 00:00 in Berlin (winter time) is 28 February 23:00 UTC.
    expect(isOutOfDate("2027-03-01", "2027-02-28T22:59:59Z", true)).toBe(true);
    expect(isOutOfDate("2027-03-01", "2027-02-28T23:00:00Z", true)).toBe(false);
  });

  it("never flags an inactive Student's plan", () => {
    expect(isOutOfDate("2026-10-01", null, false)).toBe(false);
    expect(isOutOfDate("2026-10-01", "2026-09-15T12:00:00Z", false)).toBe(false);
  });
});
