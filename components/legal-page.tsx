import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getI18n } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n/core";

/** Bump when the text of either legal page changes. */
const LAST_UPDATED = "2026-11-18";

/** Shared layout for /privacy and /terms: a title, an intro and a list of sections from `legal.<page>`. */
export async function LegalPage({ page, sections }: { page: "privacy" | "terms"; sections: readonly string[] }) {
  const { t, f } = await getI18n();
  const key = (k: string) => `legal.${page}.${k}` as MessageKey;

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/" className="inline-flex items-center gap-1 text-sm font-semibold text-mute hover:text-ink">
        <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
        {t("legal.back")}
      </Link>
      <h1 className="mt-6 text-2xl font-bold tracking-[-0.01em]">{t(key("title"))}</h1>
      <p className="mt-1 text-sm text-faint">{t("legal.updated", { date: f.isoDate(LAST_UPDATED) })}</p>
      <p className="mt-6 text-ink">{t(key("intro"))}</p>
      {sections.map((s) => (
        <section key={s} className="mt-8">
          <h2 className="text-lg font-bold">{t(key(`sections.${s}.heading`))}</h2>
          {t(key(`sections.${s}.body`))
            .split("\n\n")
            .map((p, i) => (
              <p key={i} className="mt-2 leading-relaxed text-mute">
                {p}
              </p>
            ))}
        </section>
      ))}
    </main>
  );
}
