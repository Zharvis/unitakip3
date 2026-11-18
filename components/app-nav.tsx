"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Inbox, Layers, LayoutDashboard, Users } from "lucide-react";
import { locales } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";

const NAV = [
  { href: "/", label: "nav.board", icon: LayoutDashboard },
  { href: "/students", label: "nav.students", icon: Users },
  { href: "/groups", label: "nav.groups", icon: Layers },
  { href: "/submissions", label: "nav.submissions", icon: Inbox },
] as const;

/**
 * Main navigation as pill tabs (the daily sections; the rest live in UserMenu); the current one is
 * filled pine. `pendingSubmissions` shows as a count on Submissions. Wrap in <Suspense> with <NavLinks />.
 */
export function AppNav({ pendingSubmissions }: { pendingSubmissions: number }) {
  const raw = usePathname();
  // URLs normally carry no locale, but strip one in case the rewritten path leaks through.
  const first = raw.split("/")[1];
  return (
    <NavLinks
      path={locales.includes(first) ? raw.slice(first.length + 1) || "/" : raw}
      pendingSubmissions={pendingSubmissions}
    />
  );
}

/** The nav without a current item or counts: the prerendered shell, until they are known. */
export function NavLinks({ path, pendingSubmissions = 0 }: { path?: string; pendingSubmissions?: number }) {
  const { t } = useI18n();
  const isCurrent = (href: string) =>
    path !== undefined && (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

  return (
    <nav className="-mx-4 order-last flex w-[calc(100%+2rem)] gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:order-none sm:mx-0 sm:w-auto sm:overflow-visible sm:p-0">
      {NAV.map((n) => {
        const current = isCurrent(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={current ? "page" : undefined}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors [&_svg]:size-4 ${
              current ? "bg-pine text-on-pine" : "text-mute hover:bg-sunken hover:text-ink"
            }`}
          >
            <n.icon aria-hidden />
            {t(n.label)}
            {n.href === "/submissions" && pendingSubmissions > 0 && (
              <span
                className={`rounded-full px-1.5 text-xs font-bold ${current ? "bg-on-pine text-pine" : "bg-warn-soft text-warn"}`}
                title={t("nav.pendingSubmissions", { count: pendingSubmissions })}
              >
                {pendingSubmissions}
                <span className="sr-only"> · {t("nav.pendingSubmissions", { count: pendingSubmissions })}</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
