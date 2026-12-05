import { describe, expect, it } from "vitest";
import { fromMin, nudgedEnd, nudgedStart, stepped, timesOf, toMin } from "@/modules/schedules/plan-times";

describe("plan times", () => {
  it("converts between HH:mm and minutes", () => {
    expect(toMin("08:30")).toBe(510);
    expect(fromMin(510)).toBe("08:30");
    expect(fromMin(0)).toBe("00:00");
  });

  it("keeps a drawn range inside the day and at least one step long", () => {
    expect(timesOf(480, 540)).toEqual({ start: "08:00", end: "09:00" });
    expect(timesOf(480, 480)).toEqual({ start: "08:00", end: "08:15" });
    expect(timesOf(23 * 60, 25 * 60)).toEqual({ start: "23:00", end: "23:59" });
    expect(timesOf(24 * 60, 25 * 60)).toEqual({ start: "23:44", end: "23:59" });
  });

  it("steps to the next quarter-hour mark in either direction", () => {
    expect(stepped(480, 1)).toBe(495);
    expect(stepped(480, -1)).toBe(465);
    expect(stepped(487, 1)).toBe(495);
    expect(stepped(487, -1)).toBe(480);
  });

  it("moves a start with its length, stopping at the day's edges", () => {
    expect(nudgedStart("08:00", "09:30", 1)).toEqual({ start: "08:15", end: "09:45" });
    expect(nudgedStart("00:00", "01:00", -1)).toEqual({ start: "00:00", end: "01:00" });
    expect(nudgedStart("22:45", "23:59", 1)).toEqual({ start: "22:45", end: "23:59" });
  });

  it("moves an end, never before the start or past the day", () => {
    expect(nudgedEnd("08:00", "09:00", 1)).toBe("09:15");
    expect(nudgedEnd("08:00", "08:15", -1)).toBe("08:15");
    expect(nudgedEnd("23:00", "23:45", 1)).toBe("23:59");
    expect(nudgedEnd("23:00", "23:59", -1)).toBe("23:45");
  });
});
