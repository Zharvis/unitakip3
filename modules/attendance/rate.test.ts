import { describe, expect, it, test } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import { attendanceRates, band, formatPercent, isPercentStep, type RateCell } from "./rate";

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
