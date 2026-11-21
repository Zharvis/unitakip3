import type { Metadata } from "next";
import { Nunito_Sans } from "next/font/google";
import { locales } from "@/lib/i18n/config";
import { getI18n, loadMessages } from "@/lib/i18n/server";
import { I18nProvider } from "@/lib/i18n/client";
import { SiteFooter } from "@/components/site-footer";
import "../globals.css";

const nunitoSans = Nunito_Sans({
  variable: "--font-nunito-sans",
  subsets: ["latin", "latin-ext"],
});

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
      className={`${nunitoSans.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-ground text-ink">
        <I18nProvider settings={settings} messages={await loadMessages(locale)}>
          {children}
          <SiteFooter />
        </I18nProvider>
      </body>
    </html>
  );
}
