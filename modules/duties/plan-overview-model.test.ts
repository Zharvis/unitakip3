import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import de from "@/locales/de/messages.json";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import {
  formatAssignees,
  groupOverviewByArea,
  hasOwnDuty,
  parseAssignees,
  type OverviewDuty,
} from "./plan-overview-model";

describe("parseAssignees", () => {
  it("maps valid entries, keeps the caller flag and strips unexpected properties", () => {
    const raw = [
      { first_name: "Ben", last_name: "Parker", is_me: false, id: 99, email: "ben@example.com" },
      { first_name: "Ada", last_name: "Lovelace", is_me: true },
      { first_name: "Cem", last_name: "Yılmaz" },
    ];
    expect(parseAssignees(raw)).toEqual([
      { firstName: "Ben", lastName: "Parker", isMe: false },
      { firstName: "Ada", lastName: "Lovelace", isMe: true },
      { firstName: "Cem", lastName: "Yılmaz", isMe: false },
    ]);
  });

  it("returns an empty array for non-arrays or malformed entries", () => {
    expect(parseAssignees(null)).toEqual([]);
    expect(parseAssignees("bad")).toEqual([]);
    expect(parseAssignees([null, 42, { first_name: "OnlyFirst" }, { first_name: "Ada", last_name: "Lovelace", is_me: "yes" }])).toEqual([
      { firstName: "Ada", lastName: "Lovelace", isMe: false },
    ]);
  });
});

const duty = (dutyTypeId: number, areaId: number, isMe = false): OverviewDuty => ({
  dutyTypeId,
  dutyName: `Duty ${dutyTypeId}`,
  dutyDescription: null,
  areaId,
  areaName: `Area ${areaId}`,
  assignees: [{ firstName: "Ada", lastName: "Lovelace", isMe }],
});

describe("groupOverviewByArea", () => {
  it("groups Duties under their area in the order areas first appear, keeping Duty order", () => {
    const areas = groupOverviewByArea([duty(1, 20), duty(2, 20), duty(3, 10)]);
    expect(areas.map((a) => [a.areaId, a.areaName, a.duties.map((d) => d.dutyTypeId)])).toEqual([
      [20, "Area 20", [1, 2]],
      [10, "Area 10", [3]],
    ]);
  });

  it("returns no areas for no Duties", () => {
    expect(groupOverviewByArea([])).toEqual([]);
  });
});

describe("hasOwnDuty", () => {
  it("is true only when the caller is on at least one Duty", () => {
    const base = { planTitle: null, publishedAt: null };
    expect(hasOwnDuty({ ...base, areas: groupOverviewByArea([duty(1, 1), duty(2, 1, true)]) })).toBe(true);
    expect(hasOwnDuty({ ...base, areas: groupOverviewByArea([duty(1, 1), duty(2, 2)]) })).toBe(false);
  });
});

describe("formatAssignees", () => {
  const enI18n = createI18n(localeSettings("en"), en);
  const trI18n = createI18n(localeSettings("tr"), tr);
  const deI18n = createI18n(localeSettings("de"), de);

  it("returns an empty array when nobody is assigned", () => {
    expect(formatAssignees([], enI18n)).toEqual([]);
  });

  it("formats full names, sorts them locale-aware by sort name and keeps the caller flag", () => {
    const input = [
      { firstName: "Şule", lastName: "Şahin", isMe: false },
      { firstName: "Can", lastName: "Ceylan", isMe: true },
      { firstName: "Çınar", lastName: "Çelik", isMe: false },
      { firstName: "Sema", lastName: "Sarı", isMe: false },
    ] as const;

    // Turkish collation on common.sortName ("{last}, {first}"): C < Ç and S < Ş.
    expect(formatAssignees(input, trI18n)).toEqual([
      { name: "Can Ceylan", isMe: true },
      { name: "Çınar Çelik", isMe: false },
      { name: "Sema Sarı", isMe: false },
      { name: "Şule Şahin", isMe: false },
    ]);

    // Input order is untouched.
    expect(input[0].firstName).toBe("Şule");
  });

  it("sorts by surname first across English and German", () => {
    const assignees = [
      { firstName: "Ada", lastName: "Weber", isMe: false },
      { firstName: "Zoe", lastName: "Lovelace", isMe: false },
    ];
    const names = ["Zoe Lovelace", "Ada Weber"];
    expect(formatAssignees(assignees, enI18n).map((a) => a.name)).toEqual(names);
    expect(formatAssignees(assignees, deI18n).map((a) => a.name)).toEqual(names);
  });
});
