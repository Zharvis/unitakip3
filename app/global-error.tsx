"use client";

import { useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { Nunito_Sans } from "next/font/google";
import { PageErrorPanel, type ErrorPageProps } from "@/components/page-error";
import { defaultLocale } from "@/lib/i18n/config";
import { browserLocale, pageErrorI18n } from "@/lib/i18n/page-error";
import { THEME_SCRIPT, applyTheme } from "@/lib/theme";
import "./globals.css";

const nunitoSans = Nunito_Sans({
  variable: "--font-nunito-sans",
  subsets: ["latin", "latin-ext"],
});

const noSubscription = () => () => {};

/**
 * The last resort, when the root layout itself fails: it replaces the whole document, so it brings
 * its own <html>, styles, font and theme. Without the root layout there is no [lang] and no
 * I18nProvider: on the server it speaks the default locale, and in the browser the one the proxy
 * picks for it (browserLocale), from the few messages inlined for it (pageErrorI18n).
 */
export default function GlobalError({ error, retry }: ErrorPageProps) {
  const locale = useSyncExternalStore(noSubscription, browserLocale, () => defaultLocale);
  const i18n = useMemo(() => pageErrorI18n(locale), [locale]);
  useLayoutEffect(applyTheme, []);

  return (
    <html
      lang={locale}
      dir={i18n.settings.dir}
      className={`${nunitoSans.variable} antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <title>{i18n.t("errors.page.errorTitle")}</title>
      </head>
      <body className="flex min-h-dvh flex-col bg-ground text-ink">
        <PageErrorPanel i18n={i18n} error={error} retry={retry} standalone reload />
      </body>
    </html>
  );
}
