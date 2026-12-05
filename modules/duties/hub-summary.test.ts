import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import de from "@/locales/de/messages.json";
import {
  formatGuideCounts,
  formatStaffHubSummary,
  formatStudentHubSummary,
} from "./hub-summary";
import type { MyDuty } from "./my-duties-model";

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

describe("formatStaffHubSummary", () => {
  it("shows empty-plan summary without attention tone when no active plan exists", () => {
    expect(formatStaffHubSummary(null, false, i18nEn)).toEqual({
      line: "No duty plan published yet",
    });
    expect(formatStaffHubSummary(null, true, i18nEn)).toEqual({
      line: "No duty plan published yet",
      links: [{ label: "Continue draft", href: "/duties/draft" }],
    });
  });

  it("shows calm full coverage when all active Duty types are covered and no inactive Students remain", () => {
    expect(
      formatStaffHubSummary(
        {
          totalDutyTypes: 3,
          coveredCount: 3,
          unassignedCount: 0,
          inactiveStudentCount: 0,
          gapCount: 0,
        },
        false,
        i18nEn,
      ),
    ).toEqual({
      line: "All 3 duties covered",
    });

    expect(
      formatStaffHubSummary(
        {
          totalDutyTypes: 1,
          coveredCount: 1,
          unassignedCount: 0,
          inactiveStudentCount: 0,
          gapCount: 0,
        },
        true,
        i18nEn,
      ),
    ).toEqual({
      line: "1 duty covered",
      links: [{ label: "Continue draft", href: "/duties/draft" }],
    });
  });

  it("handles an active plan when zero active Duty types remain in the catalog", () => {
    expect(
      formatStaffHubSummary(
        {
          totalDutyTypes: 0,
          coveredCount: 0,
          unassignedCount: 0,
          inactiveStudentCount: 0,
          gapCount: 0,
        },
        false,
        i18nEn,
      ),
    ).toEqual({
      line: "No active duty types",
    });
  });

  it("uses attention tone and names unassigned and inactive-student gaps when gapCount > 0", () => {
    expect(
      formatStaffHubSummary(
        {
          totalDutyTypes: 3,
          coveredCount: 2,
          unassignedCount: 1,
          inactiveStudentCount: 0,
          gapCount: 1,
        },
        false,
        i18nEn,
      ),
    ).toEqual({
      line: "2 of 3 duties covered · 1 unassigned",
      tone: "attention",
    });

    expect(
      formatStaffHubSummary(
        {
          totalDutyTypes: 2,
          coveredCount: 2,
          unassignedCount: 0,
          inactiveStudentCount: 1,
          gapCount: 1,
        },
        false,
        i18nEn,
      ),
    ).toEqual({
      line: "2 of 2 duties covered · 1 inactive student",
      tone: "attention",
    });

    expect(
      formatStaffHubSummary(
        {
          totalDutyTypes: 3,
          coveredCount: 1,
          unassignedCount: 2,
          inactiveStudentCount: 2,
          gapCount: 2,
        },
        true,
        i18nEn,
      ),
    ).toEqual({
      line: "1 of 3 duties covered · 2 unassigned · 2 inactive students",
      tone: "attention",
      links: [{ label: "Continue draft", href: "/duties/draft" }],
    });
  });

  it("localizes Staff Home summary and guide counts across TR and DE", () => {
    const gaps = {
      totalDutyTypes: 3,
      coveredCount: 2,
      unassignedCount: 1,
      inactiveStudentCount: 1,
      gapCount: 2,
    };

    expect(formatStaffHubSummary(gaps, true, i18nTr)).toEqual({
      line: "2/3 temizlik atanmış · 1 atanmamış · 1 pasif talebe",
      tone: "attention",
      links: [{ label: "Taslağa devam et", href: "/duties/draft" }],
    });
    expect(formatGuideCounts(gaps, i18nTr)).toEqual({
      "/duties": { n: 2, label: "2 temizlik eksiği" },
    });

    expect(formatStaffHubSummary(gaps, true, i18nDe)).toEqual({
      line: "2 von 3 Diensten besetzt · 1 unbesetzt · 1 inaktiver Student",
      tone: "attention",
      links: [{ label: "Entwurf fortsetzen", href: "/duties/draft" }],
    });
    expect(formatGuideCounts(gaps, i18nDe)).toEqual({
      "/duties": { n: 2, label: "2 Lücken im Dienstplan" },
    });
  });
});

describe("formatStudentHubSummary", () => {
  const myDuty = (dutyTypeId: number, dutyName: string): MyDuty => ({
    dutyTypeId,
    dutyName,
    dutyDescription: null,
    dutyPosition: dutyTypeId,
    planId: 1,
    planTitle: null,
    publishedAt: "2026-11-20T12:00:00Z",
    partners: [],
  });

  it("shows calm 'No duties assigned' when the Student has no active Duties", () => {
    expect(formatStudentHubSummary([], i18nEn)).toEqual({ line: "No duties assigned" });
    expect(formatStudentHubSummary([], i18nTr)).toEqual({ line: "Atanmış temizlik yok" });
    expect(formatStudentHubSummary([], i18nDe)).toEqual({ line: "Keine Dienste zugeteilt" });
  });

  it("lists the Student's active Duty name(s) in order without attention tone or extra links", () => {
    expect(formatStudentHubSummary([myDuty(1, "Kitchen")], i18nEn)).toEqual({
      line: "Kitchen",
    });
    expect(formatStudentHubSummary([myDuty(1, "Kitchen"), myDuty(2, "Tea")], i18nEn)).toEqual({
      line: "Kitchen, Tea",
    });
  });
});
