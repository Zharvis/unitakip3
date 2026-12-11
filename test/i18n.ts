import type { LocaleSettings } from "@/lib/i18n/config";
import { createI18n, type I18n } from "@/lib/i18n/core";
import messages from "@/locales/en/messages.json";

const english: LocaleSettings = {
  code: "en",
  name: "English",
  dir: "ltr",
  dateFormat: "DD.MM.YYYY",
  datePlaceholder: "DD.MM.YYYY",
  timeFormat: "HH:mm",
  timePlaceholder: "HH:mm",
  weekStart: 1,
  workdays: [1, 2, 3, 4, 5],
};

const cache = new Map<string, I18n>();

// The real translator and formatters over the English messages, for component tests. Mock the
// client hook with it:
//   vi.mock("@/lib/i18n/client", async () => {
//     const { testI18n } = await import("@/test/i18n");
//     return { useI18n: () => testI18n() };
//   });
// `settings` overrides the locale's formats, like `{ timeFormat: "h:mm a" }`.
export function testI18n(settings: Partial<LocaleSettings> = {}): I18n {
  const key = JSON.stringify(settings);
  if (!cache.has(key)) cache.set(key, createI18n({ ...english, ...settings }, messages));
  return cache.get(key)!;
}
