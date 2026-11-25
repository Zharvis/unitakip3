import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import de from "@/locales/de/messages.json";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import { formatPartnerNames, parsePartners } from "./my-duties-model";

describe("parsePartners", () => {
  it("maps valid snake_case partner entries and strips any unexpected properties", () => {
    const raw = [
      { first_name: "Ben", last_name: "Parker", id: 99, email: "ben@example.com" },
      { first_name: "Cem", last_name: "Yılmaz" },
    ];
    expect(parsePartners(raw)).toEqual([
      { firstName: "Ben", lastName: "Parker" },
      { firstName: "Cem", lastName: "Yılmaz" },
    ]);
  });

  it("returns an empty array for non-arrays or malformed entries", () => {
    expect(parsePartners(null)).toEqual([]);
    expect(parsePartners(undefined)).toEqual([]);
    expect(parsePartners("bad")).toEqual([]);
    expect(parsePartners([null, 42, { first_name: "OnlyFirst" }, { first_name: "Ada", last_name: "Lovelace" }])).toEqual([
      { firstName: "Ada", lastName: "Lovelace" },
    ]);
  });
});

describe("formatPartnerNames", () => {
  const enI18n = createI18n(localeSettings("en"), en);
  const trI18n = createI18n(localeSettings("tr"), tr);
  const deI18n = createI18n(localeSettings("de"), de);

  it("returns an empty array when assigned solo", () => {
    expect(formatPartnerNames([], enI18n)).toEqual([]);
  });

  it("formats partner names with common.fullName and sorts them locale-aware without mutating input", () => {
    const input = [
      { firstName: "Şule", lastName: "Şahin" },
      { firstName: "Can", lastName: "Ceylan" },
      { firstName: "Çınar", lastName: "Çelik" },
      { firstName: "Sema", lastName: "Sarı" },
    ] as const;

    // Turkish collation on common.sortName ("{last}, {first}"): C < Ç and S < Ş.
    expect(formatPartnerNames(input, trI18n)).toEqual([
      "Can Ceylan",
      "Çınar Çelik",
      "Sema Sarı",
      "Şule Şahin",
    ]);

    // Input order is untouched.
    expect(input[0].firstName).toBe("Şule");
  });

  it("formats names across English and German locales via common.fullName", () => {
    const partners = [
      { firstName: "Zoe", lastName: "Weber" },
      { firstName: "Ada", lastName: "Lovelace" },
    ];
    expect(formatPartnerNames(partners, enI18n)).toEqual(["Ada Lovelace", "Zoe Weber"]);
    expect(formatPartnerNames(partners, deI18n)).toEqual(["Ada Lovelace", "Zoe Weber"]);
  });
});
