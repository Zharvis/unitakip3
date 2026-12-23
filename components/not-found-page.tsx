import Link from "next/link";
import { House, SearchX } from "lucide-react";
import { StatusPanel } from "@/components/status-panel";
import { btn } from "@/components/ui";
import { getI18n } from "@/lib/i18n/server";

/**
 * What every `not-found.tsx` renders: a page or record that doesn't exist (`notFound()`, an unknown
 * URL). It sets no <title>: the page's metadata already renders one (React would keep both), so a
 * page that may not find its record titles itself "Page not found" then (see the Student page), as
 * the unknown-URL page and the root not-found do. Its link goes to "/", which the proxy sends a
 * signed-in user on to the page they start on (staff Home, a Student account's, a Guest's first
 * Module, or the waiting room) and shows signed-out visitors the landing page. So its label says
 * "start page", not Home: Guests have none.
 */
export async function NotFoundPage({ standalone = false }: { standalone?: boolean }) {
  const { t } = await getI18n();
  return (
    <StatusPanel
      tone="neutral"
      icon={<SearchX className="size-6" aria-hidden />}
      title={t("errors.page.notFoundTitle")}
      body={t("errors.page.notFoundBody")}
      standalone={standalone}
    >
      <Link href="/" className={btn.primary}>
        <House aria-hidden />
        {t("errors.page.home")}
      </Link>
    </StatusPanel>
  );
}
