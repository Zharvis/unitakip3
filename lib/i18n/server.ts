// Server-side i18n. The locale is the [lang] root segment (the proxy rewrites every request to
// /<locale>/…), read here through next/root-params so no component has to pass it around.

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { lang } from "next/root-params";
import type { Metadata } from "next";
import { LOCALE_COOKIE, fallbackChain, isLocale, localeSettings, negotiateLocale } from "./config";
import { createI18n, type MessageKey, type Messages } from "./core";

/** locales/<code>/messages.json, or {} for locales that only override settings (e.g. a regional variant). */
async function readMessages(code: string): Promise<Messages> {
  try {
    return (await import(`../../locales/${code}/messages.json`)).default;
  } catch {
    return {};
  }
}

function deepMerge(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    out[k] = typeof v === "object" && typeof b === "object" ? deepMerge(b, v) : v;
  }
  return out;
}

/** The locale's messages with every missing one filled in from its fallback chain. */
export const loadMessages = cache(async (code: string): Promise<Messages> => {
  const layers = await Promise.all(fallbackChain(code).reverse().map(readMessages));
  return layers.reduce(deepMerge, {});
});

/** The current request's translator and formatters: `const { t, f } = await getI18n()`. */
export const getI18n = cache(async () => {
  const code = await lang();
  if (!isLocale(code)) notFound();
  return createI18n(localeSettings(code), await loadMessages(code));
});

/**
 * getI18n() for a Server Action: an action can't read the [lang] root param, so the locale is
 * picked from the cookie and Accept-Language as the proxy did for the page (proxy.ts).
 */
export async function getActionI18n() {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  const code = negotiateLocale(jar.get(LOCALE_COOKIE)?.value, head.get("accept-language"));
  return createI18n(localeSettings(code), await loadMessages(code));
}

/** `export const generateMetadata = pageTitle("students.title")` */
export function pageTitle(key: MessageKey) {
  return async (): Promise<Metadata> => ({ title: (await getI18n()).t(key) });
}
