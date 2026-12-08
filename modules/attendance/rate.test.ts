import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import { averageRates, band, formatPercent, isPercentStep } from "./rate";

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

describe("averageRates", () => {
  it("averages non-null rate percentages and returns null when none counted", () => {
    expect(averageRates([])).toBeNull();
    expect(averageRates([null, null])).toBeNull();
    expect(averageRates([{ percent: 100, counted: 2 }, null, { percent: 50, counted: 1 }])).toBe(75);
  });
});
