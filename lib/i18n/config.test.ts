import { expect, test } from "vitest";
import { localeSettingsIn, type Registry } from "@/lib/i18n/config";

const registry: Registry = {
  defaultLocale: "en",
  locales: {
    en: { name: "English", intlLocale: "en-GB", dateFormat: "DD.MM.YYYY" },
    de: { name: "Deutsch" },
  },
};

test("a locale's own intlLocale is used, and one falling back to it keeps its own code", () => {
  expect(localeSettingsIn(registry, "en").intlLocale).toBe("en-GB");
  const de = localeSettingsIn(registry, "de");
  expect(de.intlLocale).toBe("de");
  expect(de.dateFormat).toBe("DD.MM.YYYY");
});
