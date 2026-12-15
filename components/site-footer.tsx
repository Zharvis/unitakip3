import Link from "next/link";
import { getI18n } from "@/lib/i18n/server";

/**
 * Quiet legal links, centred at the very bottom of every page outside the app shell. Inside the
 * shell they are in the account menu instead (`UserMenu`), and the shell hides this footer.
 */
export async function SiteFooter() {
  const { t } = await getI18n();
  const link = "rounded-sm transition-colors hover:text-mute focus-visible:outline-2 focus-visible:outline-pine";
  return (
    <footer
      data-site-footer
      // Inside the app shell these links sit in the account menu instead.
      className="flex justify-center gap-3 px-4 pt-6 pb-4 text-xs text-faint [body:has([data-app-shell])_&]:hidden"
    >
      <Link href="/privacy" className={link}>
        {t("legal.footer.privacy")}
      </Link>
      <span aria-hidden>·</span>
      <Link href="/terms" className={link}>
        {t("legal.footer.terms")}
      </Link>
    </footer>
  );
}
