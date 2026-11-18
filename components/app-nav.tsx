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

type Variant = "tabs" | "bar";

/**
 * Main navigation (the daily sections; the rest live in UserMenu). `tabs`: pill tabs in the top bar
 * from 640px, the current one filled pine. `bar`: a bottom tab bar below 640px, the current icon in
 * a pine pill. `pendingSubmissions` shows as a count on Submissions. Wrap in <Suspense> with <NavLinks />.
 */
export function AppNav({ variant, pendingSubmissions }: { variant: Variant; pendingSubmissions: number }) {
  const raw = usePathname();
  // URLs normally carry no locale, but strip one in case the rewritten path leaks through.
  const first = raw.split("/")[1];
  return (
    <NavLinks
      variant={variant}
      path={locales.includes(first) ? raw.slice(first.length + 1) || "/" : raw}
      pendingSubmissions={pendingSubmissions}
    />
  );
}

/** The nav without a current item or counts: the prerendered shell, until they are known. */
export function NavLinks({
  variant,
  path,
  pendingSubmissions = 0,
}: {
  variant: Variant;
  path?: string;
  pendingSubmissions?: number;
}) {
  const { t } = useI18n();
  const isCurrent = (href: string) =>
    path !== undefined && (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  const pendingLabel = t("nav.pendingSubmissions", { count: pendingSubmissions });
  const count = (current: boolean, extra = "") =>
    pendingSubmissions > 0 && (
      <span
        className={`rounded-full px-1.5 text-xs font-bold ${current ? "bg-on-pine text-pine" : "bg-warn-soft text-warn"} ${extra}`}
        title={pendingLabel}
      >
        {pendingSubmissions}
        <span className="sr-only"> · {pendingLabel}</span>
      </span>
    );

  if (variant === "bar") {
    return (
      <nav data-bottom-nav className="fixed inset-x-0 bottom-0 z-30 bg-surface/90 pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-bar-up)] backdrop-blur-md sm:hidden">
        <div className="grid grid-cols-4 px-1">
          {NAV.map((n) => {
            const current = isCurrent(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={current ? "page" : undefined}
                className={`group flex min-w-0 flex-col items-center gap-1 px-0.5 pt-2 pb-2.5 text-xs font-semibold transition-colors ${
                  current ? "text-pine" : "text-mute hover:text-ink"
                }`}
              >
                <span
                  className={`relative inline-flex h-8 w-14 items-center justify-center rounded-full transition-colors [&_svg]:size-5 ${
                    current ? "bg-pine text-on-pine" : "group-hover:bg-sunken"
                  }`}
                >
                  <n.icon aria-hidden />
                  {n.href === "/submissions" &&
                    count(false, "absolute -top-1 start-[calc(50%+0.375rem)] leading-4 ring-2 ring-surface")}
                </span>
                <span className="max-w-full truncate">{t(n.label)}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  return (
    <nav className="hidden gap-1 sm:flex">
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
            {n.href === "/submissions" && count(current)}
          </Link>
        );
      })}
    </nav>
  );
}
