import type { Metadata } from "next";
import { GoogleSignIn } from "@/components/google-sign-in";
import { LanguageSwitcher } from "@/components/language-switcher";
import { getI18n } from "@/lib/i18n/server";

/** Kept out of search engines: a public page shouldn't reveal which facility uses unitakip. */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: t("landing.title"),
    description: t("landing.description"),
    robots: { index: false, follow: false },
  };
}

/**
 * The landing page: what signed-out visitors see at "/". Deliberately general, with no data and
 * no facility name. Signed-in users never get here: the proxy sends them to the board.
 */
export default async function LandingPage() {
  const { t } = await getI18n();
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-4">
      <div className="w-full max-w-md rounded-[var(--radius-room)] bg-surface p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
        <p className="text-3xl font-bold tracking-[-0.01em] text-pine">unitakip</p>
        <h1 className="mt-6 text-xl font-bold text-balance">{t("landing.heading")}</h1>
        <p className="mt-2 text-sm text-pretty text-mute">{t("landing.body")}</p>
        <div className="mt-6">
          <GoogleSignIn />
        </div>
      </div>

      <div className="text-sm">
        <LanguageSwitcher />
      </div>
    </main>
  );
}
