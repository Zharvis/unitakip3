// The translator app/global-error.tsx uses. It replaces the root layout, I18nProvider included, so
// it gets only `errors.page`, inlined per locale at build time (PAGE_ERROR_MESSAGES, next.config.ts).

import type SourceMessages from "@/locales/en/messages.json";
import { LOCALE_COOKIE, defaultLocale, localeSettings, negotiateLocale } from "./config";
import { createI18n, type I18n } from "./core";

type PageErrorMessages = (typeof SourceMessages)["errors"]["page"];

/** `errors.page` in `code` (the default locale's for an unknown code), as a translator. */
export function pageErrorI18n(code: string): I18n {
  const all: Record<string, PageErrorMessages> = JSON.parse(process.env.PAGE_ERROR_MESSAGES ?? "{}");
  return createI18n(localeSettings(code), { errors: { page: all[code] ?? all[defaultLocale] ?? {} } });
}

/** The locale the proxy picks for this browser (proxy.ts): the `locale` cookie, else its languages. */
export function browserLocale(): string {
  const cookie = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${LOCALE_COOKIE}=`))
    ?.slice(LOCALE_COOKIE.length + 1);
  return negotiateLocale(cookie, navigator.languages.join(","));
}
