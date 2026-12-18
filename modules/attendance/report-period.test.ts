import { describe, expect, it, test } from "vitest";
import { matchingCycle } from "@/lib/cycles";
import {
  activeReportFilters,
  currentCyclePeriod,
  cyclePeriod,
  defaultPeriod,
  matchingQuickPeriod,
  periodBounds,
  periodParams,
  quickPeriod,
  reportHref,
  resolvePeriod,
  resolveReportView,
  studentHref,
} from "./report-period";

const march = { from: "2026-03-01", to: "2026-03-31" };
const febCycle = { id: 1, firstDay: "2096-02-10", lastDay: "2096-03-04" };
const marCycle = { id: 2, firstDay: "2096-03-05", lastDay: "2096-04-04" };
const singleCycle = { id: 3, firstDay: "2096-04-10", lastDay: "2096-04-10" };
const cycles = [febCycle, marCycle, singleCycle];

describe("resolveReportView", () => {
  it("defaults to matrix and accepts summary", () => {
    expect(resolveReportView(undefined)).toBe("matrix");
    expect(resolveReportView("matrix")).toBe("matrix");
    expect(resolveReportView("unknown")).toBe("matrix");
    expect(resolveReportView("summary")).toBe("summary");
    expect(resolveReportView(["summary", "matrix"])).toBe("summary");
  });
});

describe("periodParams", () => {
  it("always spells out the period and includes title only when set", () => {
    expect(periodParams({ period: march }).toString()).toBe("from=2026-03-01&to=2026-03-31");
    expect(periodParams({ period: march, titleId: 3 }).toString()).toBe("from=2026-03-01&to=2026-03-31&title=3");
  });
});

describe("reportHref", () => {
  it("builds the Report URL, omitting defaults and unset filters", () => {
    expect(reportHref({ period: march })).toBe("/attendance/report?from=2026-03-01&to=2026-03-31");
    expect(reportHref({ period: march, sort: "name", view: "matrix" })).toBe(
      "/attendance/report?from=2026-03-01&to=2026-03-31",
    );
  });

  it("includes title, group, rate sort and summary view when given", () => {
    expect(reportHref({ period: march, titleId: 3, groupPublicId: "g7x2m8", sort: "rate", view: "summary" })).toBe(
      "/attendance/report?from=2026-03-01&to=2026-03-31&title=3&group=g7x2m8&sort=rate&view=summary",
    );
  });
});

describe("studentHref", () => {
  it("links to a student's attendance page for the period", () => {
    expect(studentHref("s7x2m8", { period: march })).toBe("/attendance/students/s7x2m8?from=2026-03-01&to=2026-03-31");
  });

  it("keeps the Roll call title when there is one", () => {
    expect(studentHref("s7x2m8", { period: march, titleId: 3 })).toBe(
      "/attendance/students/s7x2m8?from=2026-03-01&to=2026-03-31&title=3",
    );
  });

  it("keeps the not-present filter when it is on", () => {
    expect(studentHref("s7x2m8", { period: march, notPresent: true })).toBe(
      "/attendance/students/s7x2m8?from=2026-03-01&to=2026-03-31&show=not-present",
    );
  });
});

describe("defaultPeriod", () => {
  it("picks the Cycle covering now in Europe/Berlin across facility midnight boundaries", () => {
    // 2096-03-04 23:00 UTC is 2096-03-05 00:00 CET (firstDay of marCycle).
    expect(defaultPeriod(new Date("2096-03-04T23:00:00Z"), cycles)).toEqual({
      from: "2096-03-05",
      to: "2096-04-04",
    });
    // 1 minute earlier is 2096-03-04 23:59 CET (lastDay of febCycle).
    expect(defaultPeriod(new Date("2096-03-04T22:59:00Z"), cycles)).toEqual({
      from: "2096-02-10",
      to: "2096-03-04",
    });
    // 2096-04-04 21:59 UTC is 2096-04-04 23:59 CEST (lastDay of marCycle).
    expect(defaultPeriod(new Date("2096-04-04T21:59:00Z"), cycles)).toEqual({
      from: "2096-03-05",
      to: "2096-04-04",
    });
    // Single-day Cycle covers that day only.
    expect(defaultPeriod(new Date("2096-04-10T10:00:00Z"), cycles)).toEqual({
      from: "2096-04-10",
      to: "2096-04-10",
    });
  });

  it("falls back to the current calendar month in Europe/Berlin when no Cycle covers now", () => {
    // 2096-04-04 22:00 UTC is 2096-04-05 00:00 CEST (gap day after marCycle).
    expect(defaultPeriod(new Date("2096-04-04T22:00:00Z"), cycles)).toEqual({
      from: "2096-04-01",
      to: "2096-04-30",
    });
    // 2096-10-31 23:30 UTC is 2096-11-01 00:30 CET.
    expect(defaultPeriod(new Date("2096-10-31T23:30:00Z"), [])).toEqual({
      from: "2096-11-01",
      to: "2096-11-30",
    });
    // Leap year February 2096 has 29 days.
    expect(defaultPeriod(new Date("2096-02-05T12:00:00Z"), cycles)).toEqual({
      from: "2096-02-01",
      to: "2096-02-29",
    });
  });
});

describe("resolvePeriod", () => {
  const midMarCycle = new Date("2096-03-15T12:00:00Z");

  it("defaults to the active Cycle when params are missing or invalid", () => {
    expect(resolvePeriod({}, midMarCycle, cycles)).toEqual({ from: "2096-03-05", to: "2096-04-04" });
    expect(resolvePeriod({ from: "2096-02-30", to: "nope" }, midMarCycle, cycles)).toEqual({
      from: "2096-03-05",
      to: "2096-04-04",
    });
  });

  it("lets explicit from and to override the active Cycle and swaps reversed bounds", () => {
    expect(resolvePeriod({ from: "2096-01-01", to: "2096-01-15" }, midMarCycle, cycles)).toEqual({
      from: "2096-01-01",
      to: "2096-01-15",
    });
    expect(resolvePeriod({ from: "2096-03-01" }, midMarCycle, cycles)).toEqual({
      from: "2096-03-01",
      to: "2096-04-04",
    });
    expect(resolvePeriod({ from: ["2096-04-10", "2096-01-01"], to: "2096-03-20" }, midMarCycle, cycles)).toEqual({
      from: "2096-03-20",
      to: "2096-04-10",
    });
  });
});

describe("period-to-Cycle matching and date-only URLs", () => {
  it("matches exact Cycle bounds and returns null for custom ranges", () => {
    expect(matchingCycle(cycles, cyclePeriod(marCycle))).toEqual(marCycle);
    expect(matchingCycle(cycles, cyclePeriod(singleCycle))).toEqual(singleCycle);
    expect(matchingCycle(cycles, { from: "2096-03-05", to: "2096-04-03" })).toBeNull();
    expect(matchingCycle(cycles, { from: "2096-03-01", to: "2096-03-31" })).toBeNull();
  });

  it("serializes Cycle selections as explicit ?from=&to= dates without a Cycle ID", () => {
    expect(reportHref({ period: cyclePeriod(marCycle) })).toBe(
      "/attendance/report?from=2096-03-05&to=2096-04-04",
    );
    expect(studentHref("s7x2m8", { period: cyclePeriod(singleCycle) })).toBe(
      "/attendance/students/s7x2m8?from=2096-04-10&to=2096-04-10",
    );
  });
});

describe("periodBounds", () => {
  it("converts inclusive facility-local days to half-open UTC [from, until) instants across DST", () => {
    // 2026-03-28 is CET (UTC+1), 2026-03-30 is CEST (UTC+2) after the March 29 spring-forward.
    const { from, until } = periodBounds({ from: "2026-03-28", to: "2026-03-29" });
    expect(from.toISOString()).toBe("2026-03-27T23:00:00.000Z");
    expect(until.toISOString()).toBe("2026-03-29T22:00:00.000Z");

    const single = periodBounds({ from: "2026-12-08", to: "2026-12-08" });
    expect(single.from.toISOString()).toBe("2026-12-07T23:00:00.000Z");
    expect(single.until.toISOString()).toBe("2026-12-08T23:00:00.000Z");
  });
});

describe("quickPeriod", () => {
  it("resolves today in Europe/Berlin across facility midnight boundaries", () => {
    // 2026-03-04 23:00 UTC is 2026-03-05 00:00 CET.
    expect(quickPeriod("today", new Date("2026-03-04T23:00:00Z"))).toEqual({
      from: "2026-03-05",
      to: "2026-03-05",
    });
    // 2026-03-04 22:59 UTC is 2026-03-04 23:59 CET.
    expect(quickPeriod("today", new Date("2026-03-04T22:59:00Z"))).toEqual({
      from: "2026-03-04",
      to: "2026-03-04",
    });
    // 2026-03-29 22:00 UTC is 2026-03-30 00:00 CEST (after spring-forward DST).
    expect(quickPeriod("today", new Date("2026-03-29T22:00:00Z"))).toEqual({
      from: "2026-03-30",
      to: "2026-03-30",
    });
  });

  it("resolves yesterday in Europe/Berlin across month, year, leap-day and DST boundaries", () => {
    expect(quickPeriod("yesterday", new Date("2026-03-05T12:00:00Z"))).toEqual({
      from: "2026-03-04",
      to: "2026-03-04",
    });
    expect(quickPeriod("yesterday", new Date("2026-01-01T00:30:00Z"))).toEqual({
      from: "2025-12-31",
      to: "2025-12-31",
    });
    expect(quickPeriod("yesterday", new Date("2028-03-01T12:00:00Z"))).toEqual({
      from: "2028-02-29",
      to: "2028-02-29",
    });
    expect(quickPeriod("yesterday", new Date("2026-03-29T22:00:00Z"))).toEqual({
      from: "2026-03-29",
      to: "2026-03-29",
    });
  });

  it("resolves thisWeek as Monday through Sunday in Europe/Berlin", () => {
    expect(quickPeriod("thisWeek", new Date("2026-04-01T12:00:00Z"))).toEqual({
      from: "2026-03-30",
      to: "2026-04-05",
    });
    expect(quickPeriod("thisWeek", new Date("2026-03-29T22:00:00Z"))).toEqual({
      from: "2026-03-30",
      to: "2026-04-05",
    });
    expect(quickPeriod("thisWeek", new Date("2026-03-29T21:59:00Z"))).toEqual({
      from: "2026-03-23",
      to: "2026-03-29",
    });
    expect(quickPeriod("thisWeek", new Date("2026-01-01T12:00:00Z"))).toEqual({
      from: "2025-12-29",
      to: "2026-01-04",
    });
  });

  it("resolves lastWeek as the previous Monday through Sunday in Europe/Berlin", () => {
    expect(quickPeriod("lastWeek", new Date("2026-04-01T12:00:00Z"))).toEqual({
      from: "2026-03-23",
      to: "2026-03-29",
    });
    expect(quickPeriod("lastWeek", new Date("2026-03-29T22:00:00Z"))).toEqual({
      from: "2026-03-23",
      to: "2026-03-29",
    });
    expect(quickPeriod("lastWeek", new Date("2026-03-29T21:59:00Z"))).toEqual({
      from: "2026-03-16",
      to: "2026-03-22",
    });
    expect(quickPeriod("lastWeek", new Date("2026-01-05T12:00:00Z"))).toEqual({
      from: "2025-12-29",
      to: "2026-01-04",
    });
  });
});

describe("quick ranges: this month and this Cycle", () => {
  it("this month is the facility-local calendar month containing now", () => {
    expect(quickPeriod("thisMonth", new Date("2026-02-14T12:00:00Z"))).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    // 23:30 UTC on 31 March is already 1 April in Berlin.
    expect(quickPeriod("thisMonth", new Date("2026-03-31T22:30:00Z"))).toEqual({ from: "2026-04-01", to: "2026-04-30" });
    expect(matchingQuickPeriod({ from: "2026-02-01", to: "2026-02-28" }, new Date("2026-02-14T12:00:00Z"))).toBe("thisMonth");
  });

  it("this Cycle is the Cycle covering today, or none when no Cycle does", () => {
    const cycles = [marCycle, febCycle];
    expect(currentCyclePeriod(new Date("2096-03-05T12:00:00Z"), cycles)).toEqual({ from: "2096-03-05", to: "2096-04-04" });
    expect(currentCyclePeriod(new Date("2096-04-06T12:00:00Z"), cycles)).toBeNull();
  });
});

describe("matchingQuickPeriod", () => {
  it("matches exact quick-filter periods and returns null for custom or Cycle periods", () => {
    const monday = new Date("2026-03-30T10:00:00Z");
    expect(matchingQuickPeriod({ from: "2026-03-30", to: "2026-03-30" }, monday)).toBe("today");
    expect(matchingQuickPeriod({ from: "2026-03-29", to: "2026-03-29" }, monday)).toBe("yesterday");
    expect(matchingQuickPeriod({ from: "2026-03-30", to: "2026-04-05" }, monday)).toBe("thisWeek");
    expect(matchingQuickPeriod({ from: "2026-03-23", to: "2026-03-29" }, monday)).toBe("lastWeek");
    expect(matchingQuickPeriod({ from: "2026-03-05", to: "2026-04-04" }, monday)).toBeNull();
    expect(matchingQuickPeriod({ from: "2026-03-30", to: "2026-04-01" }, monday)).toBeNull();
  });

  it("preserves title, group, sort and view in reportHref when selecting a quick period", () => {
    expect(
      reportHref({
        period: quickPeriod("lastWeek", new Date("2026-04-01T12:00:00Z")),
        titleId: 3,
        groupPublicId: "g7x2m8",
        sort: "rate",
        view: "summary",
      }),
    ).toBe("/attendance/report?from=2026-03-23&to=2026-03-29&title=3&group=g7x2m8&sort=rate&view=summary");
  });
});

describe("activeReportFilters", () => {
  // 2096-03-15 sits in marCycle, so the default period is marCycle.
  const now = new Date("2096-03-15T12:00:00Z");
  const defaults = { period: cyclePeriod(marCycle), titleId: null, groupPublicId: null, sort: "name", view: "matrix" } as const;

  it("shows no pills while every filter, the sort and the view are at their defaults", () => {
    expect(activeReportFilters(defaults, { now, cycles })).toEqual([]);
  });

  const home = "/attendance/report?from=2096-03-05&to=2096-04-04";

  test.each([
    { change: { titleId: 3 }, pill: { kind: "title", titleId: 3 } },
    { change: { groupPublicId: "g7x2m8" }, pill: { kind: "group", groupPublicId: "g7x2m8" } },
    { change: { sort: "rate" }, pill: { kind: "sort", sort: "rate" } },
    { change: { view: "summary" }, pill: { kind: "view", view: "summary" } },
  ] as const)("shows a removable pill for $pill.kind", ({ change, pill }) => {
    expect(activeReportFilters({ ...defaults, ...change }, { now, cycles })).toEqual([{ ...pill, removeHref: home }]);
  });

  test.each([
    { name: "another Cycle", period: cyclePeriod(febCycle), cycleId: 1, quick: null },
    { name: "a quick period", period: { from: "2096-03-15", to: "2096-03-15" }, cycleId: null, quick: "today" },
    { name: "a custom range", period: { from: "2096-01-01", to: "2096-01-15" }, cycleId: null, quick: null },
  ] as const)("shows a period pill for $name that goes back to the current Cycle", ({ period, cycleId, quick }) => {
    expect(activeReportFilters({ ...defaults, period }, { now, cycles })).toEqual([
      { kind: "period", period, cycleId, quick, removeHref: home },
    ]);
  });

  it("orders pills period, title, group, sort, view, and each removal keeps the others", () => {
    const period = { from: "2096-01-01", to: "2096-01-15" };
    const base = "/attendance/report?from=2096-01-01&to=2096-01-15";
    expect(
      activeReportFilters({ period, titleId: 3, groupPublicId: "g7x2m8", sort: "rate", view: "summary" }, { now, cycles }).map(
        (p) => [p.kind, p.removeHref],
      ),
    ).toEqual([
      ["period", "/attendance/report?from=2096-03-05&to=2096-04-04&title=3&group=g7x2m8&sort=rate&view=summary"],
      ["title", `${base}&group=g7x2m8&sort=rate&view=summary`],
      ["group", `${base}&title=3&sort=rate&view=summary`],
      ["sort", `${base}&title=3&group=g7x2m8&view=summary`],
      ["view", `${base}&title=3&group=g7x2m8&sort=rate`],
    ]);
  });
});
