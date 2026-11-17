import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { locales } from "@/lib/i18n/config";
import { getI18n, loadMessages } from "@/lib/i18n/server";
import { I18nProvider } from "@/lib/i18n/client";
import "../globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "latin-ext"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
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
  };
}

export default async function RootLayout({ children }: LayoutProps<"/[lang]">) {
  const { locale, settings } = await getI18n();
  return (
    <html
      lang={locale}
      dir={settings.dir}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <I18nProvider settings={settings} messages={await loadMessages(locale)}>
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
