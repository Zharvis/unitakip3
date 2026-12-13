import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import de from "@/locales/de/messages.json";
import { formatGuideCounts } from "./guide-counts";

const i18nEn = createI18n(localeSettings("en"), en);
const i18nTr = createI18n(localeSettings("tr"), tr);
const i18nDe = createI18n(localeSettings("de"), de);

const withGaps = (gapCount: number) => ({
  totalDutyTypes: 3,
  coveredCount: 3 - gapCount,
  unassignedCount: gapCount,
  inactiveStudentCount: 0,
  gapCount,
});

describe("formatGuideCounts", () => {
  it.each([
    ["there is no active plan", null],
    ["gapCount is zero", withGaps(0)],
  ])("omits the badge when %s", (_, counts) => {
    expect(formatGuideCounts(counts, i18nEn)).toEqual({});
  });

  it.each([
    [1, "1 duty gap"],
    [2, "2 duty gaps"],
  ])("returns the gap count badge on /duties when gapCount is %i", (n, label) => {
    expect(formatGuideCounts(withGaps(n), i18nEn)).toEqual({ "/duties": { n, label } });
  });

  it.each([
    ["TR", i18nTr, "2 temizlik eksiği"],
    ["DE", i18nDe, "2 Lücken im Dienstplan"],
  ])("localizes the badge in %s", (_, i18n, label) => {
    expect(formatGuideCounts(withGaps(2), i18n)).toEqual({ "/duties": { n: 2, label } });
  });
});
