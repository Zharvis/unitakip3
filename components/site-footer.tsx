import Link from "next/link";
import { getI18n } from "@/lib/i18n/server";

/** Quiet legal links at the very bottom of every page. */
export async function SiteFooter() {
  const { t } = await getI18n();
  const link = "rounded-sm transition-colors hover:text-mute focus-visible:outline-2 focus-visible:outline-pine";
  return (
    <footer className="flex justify-center gap-3 px-4 pt-6 pb-4 text-xs text-faint">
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
