import type { Metadata, Viewport } from "next";
import { Nunito_Sans } from "next/font/google";
import { locales } from "@/lib/i18n/config";
import { getI18n, loadMessages } from "@/lib/i18n/server";
import { I18nProvider } from "@/lib/i18n/client";
import { SiteFooter } from "@/components/site-footer";
import { ThemeSync } from "@/components/theme-picker";
import { THEME_SCRIPT } from "@/lib/theme";
import "../globals.css";

const nunitoSans = Nunito_Sans({
  variable: "--font-nunito-sans",
  subsets: ["latin", "latin-ext"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/** One static shell per language in /locales. */
export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: { default: "unitakip", template: "%s · unitakip" },
    description: t("meta.description"),
    appleWebApp: { title: "unitakip" },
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
