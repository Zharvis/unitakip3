import { describe, expect, it } from "vitest";
import { columns, period, periodBounds, studentHref, titleParam } from "./report-period";

const mark = (id: number, retired = false) => ({ id, retiredAt: retired ? "2026-01-01T00:00:00Z" : null });

describe("columns", () => {
  const marks = [mark(1), mark(2, true), mark(3), mark(4, true)];

  it("shows every active mark, in list order, counted or not", () => {
    expect(columns(marks, []).map((m) => m.id)).toEqual([1, 3]);
  });

  it("adds a retired mark, in its list place, only when it has a count in the range", () => {
    const rows: { counts: Record<number, number> }[] = [{ counts: { 1: 2 } }, { counts: { 4: 1, 3: 1 } }];
    expect(columns(marks, rows).map((m) => m.id)).toEqual([1, 3, 4]);
  });

  it("leaves out a retired mark whose count is zero", () => {
    expect(columns(marks, [{ counts: { 2: 0 } }]).map((m) => m.id)).toEqual([1, 3]);
  });
});

describe("period", () => {
  // 31 Oct 2026, 23:30 UTC is 1 Nov 2026, 00:30 in Berlin.
  const now = new Date("2026-10-31T23:30:00Z");

  it("defaults to the current facility-local month", () => {
    expect(period({}, now)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("takes the days given, and fills a missing end from the default", () => {
    expect(period({ from: "2026-09-03", to: "2026-09-20" }, now)).toEqual({ from: "2026-09-03", to: "2026-09-20" });
    expect(period({ from: "2026-11-10" }, now)).toEqual({ from: "2026-11-10", to: "2026-11-30" });
  });

  it("ignores a day that isn't one, and swaps a reversed range", () => {
    expect(period({ from: "2026-02-30", to: "nope" }, now)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(period({ from: "2026-09-20", to: "2026-09-03" }, now)).toEqual({ from: "2026-09-03", to: "2026-09-20" });
  });

  it("takes the first value of a repeated parameter", () => {
    expect(period({ from: ["2026-09-03", "2026-09-04"], to: "2026-09-05" }, now)).toEqual({ from: "2026-09-03", to: "2026-09-05" });
  });
});

describe("periodBounds", () => {
  it("runs from the first day's facility-local midnight to the midnight after the last day", () => {
    const { from, until } = periodBounds({ from: "2026-03-01", to: "2026-03-31" });
    expect(from.toISOString()).toBe("2026-02-28T23:00:00.000Z"); // CET
    expect(until.toISOString()).toBe("2026-03-31T22:00:00.000Z"); // CEST after the switch
  });

  it("rolls over the end of a year", () => {
    expect(periodBounds({ from: "2026-12-31", to: "2026-12-31" }).until.toISOString()).toBe("2026-12-31T23:00:00.000Z");
  });
});

describe("studentHref", () => {
  it("links to a student's attendance page for the period", () => {
    expect(studentHref(7, { period: { from: "2026-03-01", to: "2026-03-31" } })).toBe(
      "/attendance/students/7?from=2026-03-01&to=2026-03-31",
    );
  });

  it("keeps the Roll call title when there is one", () => {
    expect(studentHref(7, { period: { from: "2026-03-01", to: "2026-03-31" }, titleId: 3 })).toBe(
      "/attendance/students/7?from=2026-03-01&to=2026-03-31&title=3",
    );
  });
});

describe("titleParam", () => {
  const titles = [{ id: 3 }, { id: 5 }];

  it("is the asked-for title when it is one of the titles", () => {
    expect(titleParam("5", titles)).toBe(5);
    expect(titleParam(["3", "5"], titles)).toBe(3);
  });

  it("is every title (null) when none, an unknown one or no id is asked for", () => {
    expect(titleParam(undefined, titles)).toBeNull();
    expect(titleParam("4", titles)).toBeNull();
    expect(titleParam("x", titles)).toBeNull();
  });
});
