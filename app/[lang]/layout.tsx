import type { Metadata, Viewport } from "next";
import { Nunito_Sans } from "next/font/google";
import { locales } from "@/lib/i18n/config";
import { getI18n, loadMessages } from "@/lib/i18n/server";
import { I18nProvider } from "@/lib/i18n/client";
import { SiteFooter } from "@/components/site-footer";
import { ThemeSync } from "@/components/theme-picker";
import { THEME_SCRIPT } from "@/lib/theme";
import { APP_NAME } from "@/lib/app-name";
import { THEME_COLOR, manifestHref } from "@/lib/web-manifest";
import "../globals.css";

const nunitoSans = Nunito_Sans({
  variable: "--font-nunito-sans",
  subsets: ["latin", "latin-ext"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
  ],
};

/** One static shell per language in /locales. */
export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata(): Promise<Metadata> {
  const { t, locale } = await getI18n();
  return {
    title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
    description: t("meta.description"),
    appleWebApp: { title: APP_NAME },
    manifest: manifestHref(locale),
  };
}

export default async function RootLayout({ children }: LayoutProps<"/[lang]">) {
  const { locale, settings } = await getI18n();
  return (
    <html
      lang={locale}
      dir={settings.dir}
      className={`${nunitoSans.variable} antialiased`}
      // The theme script sets data-theme before React hydrates.
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col bg-ground text-ink">
        <I18nProvider settings={settings} messages={await loadMessages(locale)}>
          <ThemeSync />
          {children}
          <SiteFooter />
        </I18nProvider>
      </body>
    </html>
  );
}
