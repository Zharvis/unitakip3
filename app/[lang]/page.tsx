import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { LogIn } from "lucide-react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { btn } from "@/components/ui";
import { APP_NAME } from "@/lib/app-name";
import { getI18n } from "@/lib/i18n/server";

/** Kept out of search engines: a public page shouldn't reveal which facility uses the app. */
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
 * no facility name. Signed-in users never get here: the proxy sends them to their home.
 */
export default async function LandingPage() {
  const { t } = await getI18n();
  return (
    <>
      <header className="sticky top-0 z-30 bg-surface/90 shadow-[var(--shadow-bar)] backdrop-blur-md">
        <div className="mx-auto flex max-w-[90rem] items-center gap-2 px-4 py-2.5 sm:px-6 lg:px-7">
          <Link href="/" className="text-xl font-bold tracking-[-0.01em] text-pine">
            {APP_NAME}
          </Link>
          <span className="ms-auto text-sm">
            <LanguageSwitcher />
          </span>
          <Link href="/login" className={btn.primary}>
            <LogIn className="rtl:rotate-180" aria-hidden />
            {t("login.title")}
          </Link>
        </div>
      </header>

      <main className="relative isolate flex flex-1 items-center justify-center overflow-hidden px-4 py-16 sm:px-6 sm:py-24">
        <Backdrop />
        <div className="max-w-xl text-center">
          <h1 className="text-[1.75rem] leading-tight font-bold tracking-[-0.01em] text-balance sm:text-4xl">
            {t("landing.heading")}
          </h1>
          <p className="mx-auto mt-4 max-w-[34rem] text-base leading-relaxed text-pretty text-mute">
            {t("landing.body")}
          </p>
        </div>
      </main>
    </>
  );
}

/**
 * A faint seating plan behind the hero: a few rooms holding blank name cards, in the board's own
 * shapes. Faded out towards the centre so the copy always reads cleanly. Decorative only.
 */
function Backdrop() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_at_center,transparent_22%,black_70%)]"
    >
      <Room color="var(--pine)" className="-start-10 top-6 w-56 sm:start-[4%] sm:top-12 sm:w-72" cards={[70, 55, 85, 60]} />
      <Room color="var(--room-default)" className="-end-12 bottom-6 w-60 sm:end-[5%] sm:bottom-12 sm:w-80" cards={[60, 80, 50, 75, 65, 55]} />
      <Room color="var(--warn)" quiet className="end-[10%] top-[14%] hidden w-48 md:block" cards={[65, 50]} />
      <Room color="var(--ok)" className="start-[9%] bottom-[16%] hidden w-52 md:block" cards={[55, 75, 60]} />
    </div>
  );
}

/** One room of the backdrop: a tinted floor with blank name cards (widths in % of a cell). */
function Room({ color, quiet, className, cards }: { color: string; quiet?: boolean; className: string; cards: number[] }) {
  return (
    <div
      className={`room${quiet ? " room-quiet" : ""} absolute grid grid-cols-2 gap-2 p-3.5 opacity-80 ${className}`}
      style={{ "--c": color } as CSSProperties}
    >
      <span className="room-ink col-span-2 mb-1 h-2.5 w-1/3 rounded-full bg-current opacity-35" />
      {cards.map((w, i) => (
        <span key={i} className="flex h-10 flex-col justify-center gap-1.5 rounded-[var(--radius-card)] bg-surface px-3 shadow-[var(--shadow-card)]">
          <span className="h-1.5 rounded-full bg-line-strong" style={{ width: `${w}%` }} />
          <span className="h-1 w-2/5 rounded-full bg-line" />
        </span>
      ))}
    </div>
  );
}
