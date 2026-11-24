import { describe, expect, test } from "vitest";
import { overviewFilter, overviewHref, startedWithin } from "./overview-filter";

describe("the overview's filter in the URL", () => {
  test("reads a title, a date range and a page", () => {
    expect(overviewFilter({ title: "7", from: "2026-03-01", to: "2026-03-31", page: "3" })).toEqual({
      titleId: 7,
      from: "2026-03-01",
      to: "2026-03-31",
      page: 3,
    });
  });

  test("ignores what isn't a title id, a real day or a page number", () => {
    expect(overviewFilter({ title: "x", from: "2026-02-30", to: "yesterday", page: "0" })).toEqual({
      titleId: null,
      from: null,
      to: null,
      page: 1,
    });
    expect(overviewFilter({})).toEqual({ titleId: null, from: null, to: null, page: 1 });
  });

  test("takes the first of repeated parameters", () => {
    expect(overviewFilter({ title: ["4", "5"] }).titleId).toBe(4);
  });

  test("writes back only what is set, with page 1 left out", () => {
    expect(overviewHref({ titleId: null, from: null, to: null, page: 1 })).toBe("/attendance");
    expect(overviewHref({ titleId: 7, from: "2026-03-01", to: null, page: 2 })).toBe("/attendance?title=7&from=2026-03-01&page=2");
  });

  test("round-trips through the URL", () => {
    const filter = { titleId: 3, from: "2026-01-01", to: "2026-01-31", page: 4 };
    const qs = new URLSearchParams(overviewHref(filter).split("?")[1]);
    expect(overviewFilter(Object.fromEntries(qs))).toEqual(filter);
  });
});

describe("a date range in facility time", () => {
  test("runs from Berlin midnight of the first day to Berlin midnight after the last (winter, UTC+1)", () => {
    expect(startedWithin("2026-01-10", "2026-01-11")).toEqual({
      from: "2026-01-09T23:00:00.000Z",
      before: "2026-01-11T23:00:00.000Z",
    });
  });

  test("follows summer time (UTC+2) and the switch inside the range", () => {
    // Summer time starts on 29 March 2026.
    expect(startedWithin("2026-03-28", "2026-03-29")).toEqual({
      from: "2026-03-27T23:00:00.000Z",
      before: "2026-03-29T22:00:00.000Z",
    });
  });

  test("an open end stays open; the last day of a month or year rolls over", () => {
    expect(startedWithin(null, "2026-12-31")).toEqual({ from: null, before: "2026-12-31T23:00:00.000Z" });
    expect(startedWithin("2026-07-01", null)).toEqual({ from: "2026-06-30T22:00:00.000Z", before: null });
  });
});
