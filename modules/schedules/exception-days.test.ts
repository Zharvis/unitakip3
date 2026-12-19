import { describe, expect, it } from "vitest";
import { byDay, isEnded, overviewPeriod, pastByDay, periodDays, periodEnd, periodWindow } from "@/modules/schedules/exception-days";
import { localToDate } from "@/lib/time";

const at = (local: string) => localToDate(local).toISOString();
let nextId = 1;
const exc = (start: string, end: string) => ({ id: nextId++, startsAt: at(start), endsAt: at(end) });

const NOW = localToDate("2026-12-01T12:00");

describe("byDay", () => {
  it("puts running Exceptions under Now and the rest under their start's facility-local day, in order", () => {
    const running = exc("2026-11-28T08:00", "2026-12-03T18:00");
    const laterToday = exc("2026-12-01T15:00", "2026-12-01T16:00");
    const tomorrow1 = exc("2026-12-02T09:00", "2026-12-02T10:00");
    const tomorrow2 = exc("2026-12-02T11:00", "2026-12-02T12:00");
    const nextWeek = exc("2026-12-08T09:00", "2026-12-08T10:00");

    expect(byDay([running, laterToday, tomorrow1, tomorrow2, nextWeek], NOW)).toEqual({
      now: [running],
      days: [
        { day: "2026-12-01", items: [laterToday] },
        { day: "2026-12-02", items: [tomorrow1, tomorrow2] },
        { day: "2026-12-08", items: [nextWeek] },
      ],
    });
  });

  it("lists one spanning several days once, on the day it starts", () => {
    const holidays = exc("2026-12-20T10:00", "2027-01-06T18:00");
    expect(byDay([holidays], NOW)).toEqual({ now: [], days: [{ day: "2026-12-20", items: [holidays] }] });
  });

  it("uses the facility's day, not UTC's, near midnight", () => {
    // 00:30 in Berlin is still the previous day in UTC.
    const early = exc("2026-12-05T00:30", "2026-12-05T02:00");
    expect(byDay([early], NOW).days).toEqual([{ day: "2026-12-05", items: [early] }]);
  });

  it("counts one starting exactly now as running and leaves out ended ones", () => {
    const startsNow = exc("2026-12-01T12:00", "2026-12-01T13:00");
    const endedNow = exc("2026-12-01T11:00", "2026-12-01T12:00");
    expect(byDay([endedNow, startsNow], NOW)).toEqual({ now: [startsNow], days: [] });
  });

  it("is empty for no Exceptions", () => {
    expect(byDay([], NOW)).toEqual({ now: [], days: [] });
  });
});

describe("periodDays", () => {
  it("reads the period from the URL: 14 days by default and for anything unreadable, at most 90", () => {
    expect(periodDays(undefined)).toBe(14);
    expect(periodDays("")).toBe(14);
    expect(periodDays("abc")).toBe(14);
    expect(periodDays("0")).toBe(14);
    expect(periodDays("-3")).toBe(14);
    expect(periodDays("2.5")).toBe(14);
    expect(periodDays("30")).toBe(30);
    expect(periodDays(["60", "7"])).toBe(60);
    expect(periodDays("90")).toBe(90);
    expect(periodDays("365")).toBe(90);
  });
});

describe("periodEnd", () => {
  it("covers today and the next `days` days: it ends at the facility-local midnight after the last one", () => {
    expect(periodEnd(NOW, 14).toISOString()).toBe(at("2026-12-16T00:00"));
    expect(periodEnd(localToDate("2026-12-01T00:10"), 1).toISOString()).toBe(at("2026-12-03T00:00"));
  });

  it("follows the calendar across month ends and clock changes", () => {
    // Summer time ends on 25 October 2026.
    expect(periodEnd(localToDate("2026-10-20T23:30"), 14).toISOString()).toBe(at("2026-11-04T00:00"));
  });
});

describe("overviewPeriod", () => {
  it("reads a past range from `?past=` before the upcoming `?days=`, and ignores an unknown one", () => {
    expect({
      none: overviewPeriod({}),
      days: overviewPeriod({ days: "30" }),
      week: overviewPeriod({ past: "week", days: "30" }),
      thirty: overviewPeriod({ past: ["30"] }),
      unknown: overviewPeriod({ past: "year", days: "60" }),
    }).toEqual({
      none: { kind: "upcoming", days: 14 },
      days: { kind: "upcoming", days: 30 },
      week: { kind: "past", range: "week" },
      thirty: { kind: "past", range: "30" },
      unknown: { kind: "upcoming", days: 60 },
    });
  });
});

describe("periodWindow", () => {
  // 1 December 2026 is a Tuesday.
  it.each([
    { period: { kind: "upcoming", days: 14 } as const, from: NOW.toISOString(), until: at("2026-12-16T00:00") },
    // Last week: the calendar week before this one, Monday to Sunday.
    { period: { kind: "past", range: "week" } as const, from: at("2026-11-23T00:00"), until: at("2026-11-30T00:00") },
    // The last 30 days: from midnight 30 days ago until now.
    { period: { kind: "past", range: "30" } as const, from: at("2026-11-01T00:00"), until: NOW.toISOString() },
  ])("$period.kind $period.range$period.days runs from $from until $until", ({ period, from, until }) => {
    const w = periodWindow(NOW, period);
    expect({ from: w.from.toISOString(), until: w.until.toISOString() }).toEqual({ from, until });
  });

  it("on a Monday, last week is the one that ended at midnight", () => {
    const w = periodWindow(localToDate("2026-11-30T08:00"), { kind: "past", range: "week" });
    expect([w.from.toISOString(), w.until.toISOString()]).toEqual([at("2026-11-23T00:00"), at("2026-11-30T00:00")]);
  });
});

describe("pastByDay", () => {
  it("groups by the facility-local day they start, newest day first and by start within a day, ended or not", () => {
    const longAgo = exc("2026-10-20T08:00", "2026-11-03T18:00");
    const sat1 = exc("2026-11-28T09:00", "2026-11-28T10:00");
    const sat2 = exc("2026-11-28T15:00", "2026-11-28T16:00");
    const stillRunning = exc("2026-11-30T09:00", "2026-12-03T10:00");

    expect(pastByDay([longAgo, sat1, sat2, stillRunning])).toEqual([
      { day: "2026-11-30", items: [stillRunning] },
      { day: "2026-11-28", items: [sat1, sat2] },
      { day: "2026-10-20", items: [longAgo] },
    ]);
  });
});

describe("isEnded", () => {
  const now = new Date("2026-03-02T13:30:00Z");
  it.each([
    ["a minute ago", "2026-03-02T13:29:00Z", true],
    ["at this very moment (its end is not part of it)", "2026-03-02T13:30:00Z", true],
    ["in a minute", "2026-03-02T13:31:00Z", false],
  ])("an Exception that ends %s has ended: %s", (_, endsAt, ended) => {
    expect(isEnded({ endsAt }, now)).toBe(ended);
  });
});
