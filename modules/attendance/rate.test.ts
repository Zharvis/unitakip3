import { describe, expect, it, test } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import { attendanceRates, band, dailyRates, formatPercent, isPercentStep, lastDays, periodRate, weekOverWeek, type DatedCell, type DatedMarkCount, type DayRate, type RateCell } from "./rate";

const { t } = createI18n(localeSettings("en"), en);

describe("isPercentStep", () => {
  it("accepts whole percentages from 0 to 100 in steps of 5", () => {
    expect(isPercentStep(0)).toBe(true);
    expect(isPercentStep(75)).toBe(true);
    expect(isPercentStep(100)).toBe(true);
    expect(isPercentStep(73)).toBe(false);
    expect(isPercentStep(-5)).toBe(false);
    expect(isPercentStep(105)).toBe(false);
    expect(isPercentStep(75.5)).toBe(false);
    expect(isPercentStep("75")).toBe(false);
    expect(isPercentStep(null)).toBe(false);
  });
});

describe("formatPercent", () => {
  it("formats a 0–100 percentage using the locale", () => {
    expect(formatPercent(t, 92)).toBe("92%");
    expect(formatPercent(t, 0)).toBe("0%");
    expect(formatPercent(t, 100)).toBe("100%");
  });
});

describe("band", () => {
  const defaults = { lower: 75, upper: 90 };

  it("is green from the upper level and yellow from the lower level (defaults 75 and 90)", () => {
    expect(band(90, defaults)).toBe("green");
    expect(band(100, defaults)).toBe("green");
    expect(band(75, defaults)).toBe("yellow");
    expect(band(89.99, defaults)).toBe("yellow");
  });

  it("is red below the lower level, decided by the unrounded rate", () => {
    // 74.99 rounds to 75% on screen, but is still red.
    expect(band(74.99, defaults)).toBe("red");
    expect(band(0, defaults)).toBe("red");
  });

  it("follows custom levels", () => {
    const levels = { lower: 50, upper: 60 };
    expect(band(60, levels)).toBe("green");
    expect(band(59.9, levels)).toBe("yellow");
    expect(band(50, levels)).toBe("yellow");
    expect(band(49.9, levels)).toBe("red");
    expect(band(0, { lower: 0, upper: 5 })).toBe("yellow");
  });
});

describe("attendanceRates", () => {
  // Present 100, late 75, absent 0, excused Not counted, trip retired but still weighted 50.
  const marks = [
    { id: 1, weight: 100 },
    { id: 2, weight: 75 },
    { id: 3, weight: 0 },
    { id: 4, weight: null },
    { id: 5, weight: 50 },
  ];
  const cell = (studentId: number, rollCallId: number, markId: number | null): RateCell => ({ studentId, rollCallId, markId });

  test.each<{
    name: string;
    cells: RateCell[];
    sections?: number[][];
    expected: {
      byStudent: [number, { percent: number; counted: number } | null][];
      byRollCall: [number, number | null][];
      bySection: (number | null)[];
      overall: number | null;
    };
  }>([
    {
      name: "leaves Not counted marks out of both sides",
      cells: [cell(1, 10, 1), cell(1, 11, 4), cell(1, 12, 2)],
      expected: { byStudent: [[1, { percent: 87.5, counted: 2 }]], byRollCall: [[10, 100], [11, null], [12, 75]], bySection: [], overall: 87.5 },
    },
    {
      name: "leaves unmarked cells out of both sides",
      cells: [cell(1, 10, null), cell(1, 11, 3)],
      expected: { byStudent: [[1, { percent: 0, counted: 1 }]], byRollCall: [[10, null], [11, 0]], bySection: [], overall: 0 },
    },
    {
      name: "counts a retired mark with its current weight",
      cells: [cell(1, 10, 5), cell(1, 11, 1)],
      expected: { byStudent: [[1, { percent: 75, counted: 2 }]], byRollCall: [[10, 50], [11, 100]], bySection: [], overall: 75 },
    },
    {
      name: "counts 0% like absent, unlike Not counted",
      cells: [cell(1, 10, 3), cell(2, 10, 4)],
      expected: { byStudent: [[1, { percent: 0, counted: 1 }], [2, null]], byRollCall: [[10, 0]], bySection: [], overall: 0 },
    },
    {
      name: "pools a Roll call over its cells but weighs each student equally in sections and overall",
      // Ada: 100, 100, 100 -> 100. Ben: 0 -> 0. Cem: Not counted only -> no rate, skipped.
      cells: [cell(1, 10, 1), cell(1, 11, 1), cell(1, 12, 1), cell(2, 10, 3), cell(3, 10, 4)],
      sections: [[1, 2], [3]],
      expected: {
        byStudent: [[1, { percent: 100, counted: 3 }], [2, { percent: 0, counted: 1 }], [3, null]],
        byRollCall: [[10, 50], [11, 100], [12, 100]],
        bySection: [50, null],
        overall: 50,
      },
    },
    {
      name: "has no rate anywhere with nothing counted",
      cells: [cell(1, 10, null), cell(2, 10, 4)],
      sections: [[1, 2]],
      expected: { byStudent: [[1, null], [2, null]], byRollCall: [[10, null]], bySection: [null], overall: null },
    },
  ])("$name", ({ cells, sections, expected }) => {
    const rates = attendanceRates({ cells, marks, sections });
    expect({
      byStudent: [...rates.byStudent],
      byRollCall: [...rates.byRollCall],
      bySection: rates.bySection,
      overall: rates.overall,
    }).toEqual(expected);
  });
});

describe("per-day and per-period rates (staff Home)", () => {
  const marks = [
    { id: 1, weight: 100 },
    { id: 2, weight: 75 },
    { id: 3, weight: 0 },
    { id: 4, weight: null },
  ];
  /** A cell of a Roll call started at `startedAt` (an instant). */
  const at = (startedAt: string, markId: number | null, studentId = 1, rollCallId = 1): DatedCell => ({ studentId, rollCallId, markId, startedAt });
  const rates = (cells: DatedCell[], days: string[]) => dailyRates({ cells, marks, days }).map((d) => d.percent);

  test("lastDays lists facility-local days ending today, once each across a DST change", () => {
    // Berlin switches to summer time on 2026-03-29 (a 23 hour day).
    expect(lastDays(new Date("2026-03-30T10:00:00Z"), 4)).toEqual(["2026-03-27", "2026-03-28", "2026-03-29", "2026-03-30"]);
    // Just after midnight in Berlin it is already the next day.
    expect(lastDays(new Date("2026-03-30T22:30:00Z"), 2)).toEqual(["2026-03-30", "2026-03-31"]);
  });

  test("a day with no cells, or none counted, is a gap, not 0%", () => {
    const cells = [at("2026-06-02T08:00:00Z", 4), at("2026-06-03T08:00:00Z", null), at("2026-06-04T08:00:00Z", 3)];
    expect(rates(cells, ["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-04"])).toEqual([null, null, null, 0]);
  });

  test("Not-counted marks are left out and Mark weights apply, pooled across the day's Roll calls", () => {
    const cells = [
      at("2026-06-02T07:00:00Z", 1, 1, 1),
      at("2026-06-02T07:00:00Z", 2, 2, 1),
      at("2026-06-02T07:00:00Z", 4, 3, 1),
      at("2026-06-02T12:00:00Z", 3, 1, 2),
      at("2026-06-02T12:00:00Z", 1, 2, 2),
    ];
    // (100 + 75 + 0 + 100) / 4 counted marks.
    expect(rates(cells, ["2026-06-02"])).toEqual([68.75]);
  });

  test.each([
    { name: "before midnight in summer time (UTC+2)", startedAt: "2026-06-02T21:59:00Z", day: "2026-06-02" },
    { name: "at midnight in summer time", startedAt: "2026-06-02T22:00:00Z", day: "2026-06-03" },
    { name: "before midnight in winter time (UTC+1)", startedAt: "2026-01-14T22:59:00Z", day: "2026-01-14" },
    { name: "at midnight in winter time", startedAt: "2026-01-14T23:00:00Z", day: "2026-01-15" },
    { name: "late on the day summer time starts", startedAt: "2026-03-29T21:59:00Z", day: "2026-03-29" },
    { name: "just after midnight after summer time started", startedAt: "2026-03-29T22:00:00Z", day: "2026-03-30" },
    { name: "late on the day winter time starts (a 25 hour day)", startedAt: "2026-10-25T22:59:00Z", day: "2026-10-25" },
    { name: "just after midnight after winter time started", startedAt: "2026-10-25T23:00:00Z", day: "2026-10-26" },
  ])("puts a Roll call $name on $day", ({ startedAt, day }) => {
    const days = [day, "2026-12-31"];
    expect(rates([at(startedAt, 1)], days)).toEqual([100, null]);
  });

  test("a period's rate pools every cell of its facility-local days, the week from Monday to Sunday", () => {
    const week = { from: "2026-03-23", to: "2026-03-29" };
    const cells = [
      at("2026-03-22T22:59:00Z", 3), // Sunday 22nd 23:59 Berlin: the week before
      at("2026-03-22T23:00:00Z", 1), // Monday 23rd 00:00
      at("2026-03-29T21:59:00Z", 2), // Sunday 29th 23:59 (summer time): last minute of the week
      at("2026-03-29T22:00:00Z", 3), // Monday 30th 00:00: next week
    ];
    expect(periodRate({ cells, marks, period: week })).toBe(87.5);
    expect(periodRate({ cells, marks, period: { from: "2026-04-01", to: "2026-04-07" } })).toBeNull();
  });

  /** The same Cells counted per Roll call and mark, as staff Home reads them (`saved_mark_counts`). */
  const counted = (cells: DatedCell[]): DatedMarkCount[] => {
    const counts = new Map<string, DatedMarkCount>();
    for (const { rollCallId, markId, startedAt } of cells) {
      const key = `${rollCallId}:${markId}`;
      const count = counts.get(key) ?? { startedAt, markId, cells: 0 };
      count.cells += 1;
      counts.set(key, count);
    }
    return [...counts.values()];
  };

  test.each([
    {
      name: "weighted marks over a day's Roll calls",
      cells: [at("2026-06-02T07:00:00Z", 1, 1, 1), at("2026-06-02T07:00:00Z", 1, 2, 1), at("2026-06-02T07:00:00Z", 2, 3, 1), at("2026-06-02T12:00:00Z", 3, 1, 2), at("2026-06-02T12:00:00Z", 2, 2, 2)],
      // (100 + 100 + 75 + 0 + 75) / 5
      expected: [70, null],
    },
    {
      name: "unmarked Cells, Not counted marks and marks missing from the list",
      cells: [at("2026-06-02T07:00:00Z", null, 1), at("2026-06-02T07:00:00Z", null, 2), at("2026-06-02T07:00:00Z", 4, 3), at("2026-06-02T07:00:00Z", 99, 4), at("2026-06-03T07:00:00Z", 3, 1, 2)],
      expected: [null, 0],
    },
    {
      name: "Cells either side of midnight",
      cells: [at("2026-06-02T21:59:00Z", 3, 1, 1), at("2026-06-02T21:59:00Z", 1, 2, 1), at("2026-06-02T22:00:00Z", 2, 1, 2), at("2026-06-02T22:00:00Z", 2, 2, 2)],
      expected: [50, 75],
    },
  ])("$name count the same one by one and counted per Roll call and mark", ({ cells, expected }) => {
    const days = ["2026-06-02", "2026-06-03"];
    const period = { from: days[0], to: days[1] };
    expect(rates(cells, days)).toEqual(expected);
    expect(dailyRates({ cells: counted(cells), marks, days })).toEqual(dailyRates({ cells, marks, days }));
    expect(periodRate({ cells: counted(cells), marks, period })).toBe(periodRate({ cells, marks, period }));
  });

  test("weekOverWeek pairs each day of the second week with the same weekday a week earlier", () => {
    const days: DayRate[] = Array.from({ length: 14 }, (_, i) => ({ day: `2026-06-${String(i + 1).padStart(2, "0")}`, percent: i === 3 ? null : i * 5 }));
    const paired = weekOverWeek(days);
    expect(paired).toHaveLength(7);
    expect(paired[0]).toEqual({ current: days[7], previous: days[0] });
    expect(paired[3]).toEqual({ current: { day: "2026-06-11", percent: 50 }, previous: { day: "2026-06-04", percent: null } });
    expect(paired.at(-1)).toEqual({ current: days[13], previous: days[6] });
  });

  test.each([0, 7, 13, 15])("weekOverWeek refuses %i days", (length) => {
    expect(() => weekOverWeek(Array.from({ length }, (_, i) => ({ day: String(i), percent: null })))).toThrow();
  });
});
