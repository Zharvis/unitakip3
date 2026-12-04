import { describe, expect, it } from "vitest";
import { periodParams, reportHref, studentHref } from "./report-period";

const march = { from: "2026-03-01", to: "2026-03-31" };

describe("periodParams", () => {
  it("always spells out the period and includes title only when set", () => {
    expect(periodParams({ period: march }).toString()).toBe("from=2026-03-01&to=2026-03-31");
    expect(periodParams({ period: march, titleId: 3 }).toString()).toBe("from=2026-03-01&to=2026-03-31&title=3");
  });
});

describe("reportHref", () => {
  it("builds the Report URL, omitting default sort and unset filters", () => {
    expect(reportHref({ period: march })).toBe("/attendance/report?from=2026-03-01&to=2026-03-31");
    expect(reportHref({ period: march, sort: "name" })).toBe("/attendance/report?from=2026-03-01&to=2026-03-31");
  });

  it("includes title, group and rate sort when given", () => {
    expect(reportHref({ period: march, titleId: 3, groupId: 9, sort: "rate" })).toBe(
      "/attendance/report?from=2026-03-01&to=2026-03-31&title=3&group=9&sort=rate",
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
