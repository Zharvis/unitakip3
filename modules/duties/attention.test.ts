import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import de from "@/locales/de/messages.json";
import { gapAttention } from "./attention";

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

describe("gapAttention", () => {
  it.each([
    ["there is no active plan", null],
    ["gapCount is zero", withGaps(0)],
  ])("offers nothing when %s", (_, counts) => {
    expect(gapAttention(counts, i18nEn)).toEqual([]);
  });

  it.each([
    [1, "1 duty gap"],
    [2, "2 duty gaps"],
  ])("names the gaps with a link to Duties when gapCount is %i", (n, label) => {
    expect(gapAttention(withGaps(n), i18nEn)).toEqual([{ id: "dutyGaps", label, href: "/duties", count: n }]);
  });

  it.each([
    ["TR", i18nTr, "2 temizlik eksiği"],
    ["DE", i18nDe, "2 Lücken im Dienstplan"],
  ])("localizes the label in %s", (_, i18n, label) => {
    expect(gapAttention(withGaps(2), i18n)).toEqual([{ id: "dutyGaps", label, href: "/duties", count: 2 }]);
  });
});
