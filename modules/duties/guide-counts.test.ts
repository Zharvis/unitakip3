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

describe("formatGuideCounts", () => {
  it("omits the badge when there is no active plan or when gapCount is zero", () => {
    expect(formatGuideCounts(null, i18nEn)).toEqual({});
    expect(
      formatGuideCounts(
        {
          totalDutyTypes: 2,
          coveredCount: 2,
          unassignedCount: 0,
          inactiveStudentCount: 0,
          gapCount: 0,
        },
        i18nEn,
      ),
    ).toEqual({});
  });

  it("returns the gap count badge on /duties when gapCount is positive", () => {
    expect(
      formatGuideCounts(
        {
          totalDutyTypes: 2,
          coveredCount: 1,
          unassignedCount: 1,
          inactiveStudentCount: 0,
          gapCount: 1,
        },
        i18nEn,
      ),
    ).toEqual({
      "/duties": { n: 1, label: "1 duty gap" },
    });

    expect(
      formatGuideCounts(
        {
          totalDutyTypes: 3,
          coveredCount: 1,
          unassignedCount: 2,
          inactiveStudentCount: 0,
          gapCount: 2,
        },
        i18nEn,
      ),
    ).toEqual({
      "/duties": { n: 2, label: "2 duty gaps" },
    });
  });
});

describe("formatGuideCounts localized", () => {
  it("localizes the badge across TR and DE", () => {
    const gaps = { totalDutyTypes: 3, coveredCount: 2, unassignedCount: 1, inactiveStudentCount: 1, gapCount: 2 };
    expect(formatGuideCounts(gaps, i18nTr)).toEqual({ "/duties": { n: 2, label: "2 temizlik eksiği" } });
    expect(formatGuideCounts(gaps, i18nDe)).toEqual({ "/duties": { n: 2, label: "2 Lücken im Dienstplan" } });
  });
});
