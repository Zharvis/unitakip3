import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { APP_NAME } from "@/lib/app-name";
import de from "@/locales/de/messages.json";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";

describe("i18n formatters", () => {
  it("formats month and year across locales and respects monthNames overrides", () => {
    const enI18n = createI18n(localeSettings("en"), en);
    const deI18n = createI18n(localeSettings("de"), de);
    const trI18n = createI18n(localeSettings("tr"), tr);

    expect(enI18n.f.monthYear(2026, 12)).toBe("December 2026");
    expect(deI18n.f.monthYear(2026, 12)).toBe("Dezember 2026");
    expect(trI18n.f.monthYear(2026, 12)).toBe("Aralık 2026");

    const custom = createI18n(
      {
        ...localeSettings("en"),
        monthNames: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "CustomDec"],
      },
      en,
    );
    expect(custom.f.monthYear(2026, 12)).toBe("CustomDec 2026");
  });

  it("respects locale.json dateFormat and weekdayNames overrides", () => {
    const custom = createI18n(
      {
        ...localeSettings("en"),
        dateFormat: "DD.MM.YYYY",
        weekdayNames: { long: ["Mon*", "Tue*", "Wed*", "Thu*", "Fri*", "Sat*", "Sun*"] },
      },
      en,
    );
    expect(custom.f.isoDate("2026-12-01")).toBe("01.12.2026");
    expect(custom.f.weekday(2, "long")).toBe("Tue*");
  });

  it("lists text as text, to pass into a message, in each locale's words", () => {
    expect(createI18n(localeSettings("en"), en).f.list(["Tue", "Thu"])).toBe("Tue and Thu");
    expect(createI18n(localeSettings("tr"), tr).f.list(["Sal", "Per", "Cum"])).toBe("Sal, Per ve Cum");
  });
});

describe("i18n translator", () => {
  it("fills {app} with the app's name in every message, unless a value overrides it", () => {
    const { t } = createI18n(localeSettings("en"), { greet: "Welcome to {app}, {name}." });
    // @ts-expect-error -- a message id outside the English source, for this test only
    expect(t("greet", { name: "Ada" })).toBe(`Welcome to ${APP_NAME}, Ada.`);
    // @ts-expect-error -- as above
    expect(t("greet", { name: "Ada", app: "other" })).toBe("Welcome to other, Ada.");
  });
});
