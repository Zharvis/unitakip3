import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import de from "@/locales/de/messages.json";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import { rateWindowCaption } from "./my-attendance-window";

const dotted = (code: "en" | "de" | "tr", messages: typeof en) =>
  createI18n({ ...localeSettings(code), dateFormat: "DD.MM.YYYY" }, messages);

describe("rateWindowCaption", () => {
  it("formats an active multi-day or single-day Cycle caption in English", () => {
    const i18n = dotted("en", en);
    expect(rateWindowCaption(i18n, { from: "2026-12-01", to: "2026-12-31" }, "cycle")).toBe(
      "Current cycle, 01.12.2026 – 31.12.2026",
    );
    expect(rateWindowCaption(i18n, { from: "2026-12-08", to: "2026-12-08" }, "cycle")).toBe(
      "Current cycle, 08.12.2026",
    );
  });

  it("keeps the Last 4 weeks caption during the 4-week fallback", () => {
    const i18n = dotted("en", en);
    expect(rateWindowCaption(i18n, { from: "2026-11-16", to: "2026-12-13" }, "fourWeeks")).toBe(
      "Last 4 weeks, 16.11.2026 – 13.12.2026",
    );
  });

  it("localizes Cycle and 4-week captions across de and tr", () => {
    const deI18n = dotted("de", de);
    const trI18n = dotted("tr", tr);

    expect(rateWindowCaption(deI18n, { from: "2026-12-01", to: "2026-12-31" }, "cycle")).toBe(
      "Aktueller Zyklus, 01.12.2026 – 31.12.2026",
    );
    expect(rateWindowCaption(deI18n, { from: "2026-11-16", to: "2026-12-13" }, "fourWeeks")).toBe(
      "Letzte 4 Wochen, 16.11.2026 – 13.12.2026",
    );

    expect(rateWindowCaption(trI18n, { from: "2026-12-01", to: "2026-12-31" }, "cycle")).toBe(
      "Geçerli döngü, 01.12.2026 – 31.12.2026",
    );
    expect(rateWindowCaption(trI18n, { from: "2026-11-16", to: "2026-12-13" }, "fourWeeks")).toBe(
      "Son 4 hafta, 16.11.2026 – 13.12.2026",
    );
  });
});
