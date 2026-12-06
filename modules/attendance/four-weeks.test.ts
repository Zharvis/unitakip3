import { describe, expect, it } from "vitest";
import { mondayAlignedFourWeeks } from "./four-weeks";

describe("mondayAlignedFourWeeks", () => {
  it("starts on the Monday three weeks before this week's and ends today (facility time)", () => {
    // Wednesday 9 Dec 2026, 12:00 in Berlin: this week starts Monday 7 Dec.
    expect(mondayAlignedFourWeeks(new Date("2026-12-09T11:00:00Z"))).toEqual({ from: "2026-11-16", to: "2026-12-09" });
  });

  it("covers exactly four full weeks on a Sunday", () => {
    expect(mondayAlignedFourWeeks(new Date("2026-12-13T11:00:00Z"))).toEqual({ from: "2026-11-16", to: "2026-12-13" });
  });

  it("starts today's week anew on a Monday", () => {
    expect(mondayAlignedFourWeeks(new Date("2026-12-14T11:00:00Z"))).toEqual({ from: "2026-11-23", to: "2026-12-14" });
  });

  it("uses the facility's day, not UTC's", () => {
    // 23:30 UTC on Sunday 13 Dec is already Monday 14 Dec 00:30 in Berlin.
    expect(mondayAlignedFourWeeks(new Date("2026-12-13T23:30:00Z"))).toEqual({ from: "2026-11-23", to: "2026-12-14" });
  });

  it("crosses month and DST boundaries by calendar day", () => {
    // Monday 30 Mar 2026 (DST began 29 Mar): window from Monday 9 Mar.
    expect(mondayAlignedFourWeeks(new Date("2026-03-30T10:00:00Z"))).toEqual({ from: "2026-03-09", to: "2026-03-30" });
  });
});
