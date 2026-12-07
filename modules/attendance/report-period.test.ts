import { describe, expect, it } from "vitest";
import { matchingCycle } from "@/lib/cycles";
import {
  cyclePeriod,
  defaultPeriod,
  periodBounds,
  periodParams,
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
    expect(reportHref({ period: march, titleId: 3, groupId: 9, sort: "rate", view: "summary" })).toBe(
      "/attendance/report?from=2026-03-01&to=2026-03-31&title=3&group=9&sort=rate&view=summary",
    );
  });
});

describe("studentHref", () => {
  it("links to a student's attendance page for the period", () => {
    expect(studentHref(7, { period: march })).toBe("/attendance/students/7?from=2026-03-01&to=2026-03-31");
  });

  it("keeps the Roll call title when there is one", () => {
    expect(studentHref(7, { period: march, titleId: 3 })).toBe(
      "/attendance/students/7?from=2026-03-01&to=2026-03-31&title=3",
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
    expect(studentHref(7, { period: cyclePeriod(singleCycle) })).toBe(
      "/attendance/students/7?from=2096-04-10&to=2096-04-10",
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
