"use client";

import { usePathname } from "next/navigation";
import { createContext, use, useMemo } from "react";
import { publicRollCallPath } from "@/lib/roll-call-paths";
import { locales, type LocaleSettings } from "./config";
import { createI18n, type I18n, type Messages } from "./core";

const I18nContext = createContext<I18n | null>(null);

/** Mounted once in the root layout with the current locale's settings and messages. */
export function I18nProvider({
  settings,
  messages,
  children,
}: {
  settings: LocaleSettings;
  messages: Messages;
  children: React.ReactNode;
}) {
  const i18n = useMemo(() => createI18n(settings, messages), [settings, messages]);
  return <I18nContext value={i18n}>{children}</I18nContext>;
}

/** Translator and formatters for Client Components: `const { t, f } = useI18n()`. */
export function useI18n() {
  const i18n = use(I18nContext);
  if (!i18n) throw new Error("useI18n() needs an <I18nProvider> above it.");
  return i18n;
}

/**
 * The current path as the browser shows it: without a locale prefix (URLs normally carry none, but
 * a rewrite can leak one), and a Roll call taker's copy of a Roll call page at its public URL.
 */
export function useAppPath() {
  const raw = usePathname();
  const first = raw.split("/")[1];
  return publicRollCallPath(locales.includes(first) ? raw.slice(first.length + 1) || "/" : raw);
}
