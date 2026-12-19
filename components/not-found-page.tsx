import Link from "next/link";
import { House, SearchX } from "lucide-react";
import { StatusPanel } from "@/components/status-panel";
import { btn } from "@/components/ui";
import { getI18n } from "@/lib/i18n/server";
import { APP_NAME } from "@/lib/app-name";

/**
 * What every `not-found.tsx` renders: a page or record that doesn't exist (`notFound()`, an unknown
 * URL). Its <title> names the page as not found even where the page's own metadata titled it already:
 * a not-found.tsx below the root can't set metadata. Its link goes to "/", which the proxy sends a
 * signed-in user on to their own Home (staff Home, a Student account's, or the waiting room) and
 * shows signed-out visitors the landing page.
 */
export async function NotFoundPage({ standalone = false }: { standalone?: boolean }) {
  const { t } = await getI18n();
  return (
    <>
      <title>{`${t("errors.page.notFoundTitle")} · ${APP_NAME}`}</title>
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
    </>
  );
}
