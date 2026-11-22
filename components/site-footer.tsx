import Link from "next/link";
import { getI18n } from "@/lib/i18n/server";

/**
 * Quiet legal links. `page`: centred at the very bottom of every page outside the app shell (the
 * shell hides it). `guide`: start-aligned at the foot of the app shell's guide.
 */
export async function SiteFooter({ variant = "page" }: { variant?: "page" | "guide" }) {
  const { t } = await getI18n();
  const link = "rounded-sm transition-colors hover:text-mute focus-visible:outline-2 focus-visible:outline-pine";
  return (
    <footer
      data-site-footer={variant}
      className={
        variant === "guide"
          ? "flex flex-wrap gap-x-3 gap-y-1 px-3 text-xs font-semibold text-faint"
          : // Inside the app shell these links sit at the foot of the guide instead.
            "flex justify-center gap-3 px-4 pt-6 pb-4 text-xs text-faint [body:has([data-app-shell])_&]:hidden"
      }
    >
      <Link href="/privacy" className={link}>
        {t("legal.footer.privacy")}
      </Link>
      {variant === "page" && <span aria-hidden>·</span>}
      <Link href="/terms" className={link}>
        {t("legal.footer.terms")}
      </Link>
    </footer>
  );
}
