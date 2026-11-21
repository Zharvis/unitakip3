// Server-side i18n. The locale is the [lang] root segment (the proxy rewrites every request to
// /<locale>/…), read here through next/root-params so no component has to pass it around.

import { cache } from "react";
import { notFound } from "next/navigation";
import { lang } from "next/root-params";
import type { Metadata } from "next";
import { fallbackChain, isLocale, localeSettings } from "./config";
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

/** `export const generateMetadata = pageTitle("students.title")` */
export function pageTitle(key: MessageKey) {
  return async (): Promise<Metadata> => ({ title: (await getI18n()).t(key) });
}
