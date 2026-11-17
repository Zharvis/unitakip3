"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { History, Layers, LayoutDashboard, MapPin, Settings, Users } from "lucide-react";
import { locales } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";

const NAV = [
  { href: "/", label: "nav.board", icon: LayoutDashboard },
  { href: "/students", label: "nav.students", icon: Users },
  { href: "/groups", label: "nav.groups", icon: Layers },
  { href: "/locations", label: "nav.locations", icon: MapPin },
  { href: "/history", label: "nav.history", icon: History },
  { href: "/settings", label: "nav.settings", icon: Settings },
] as const;

/** Main navigation as pill tabs; the current section is filled pine. Wrap in <Suspense> with <NavLinks />. */
export function AppNav() {
  const raw = usePathname();
  // URLs normally carry no locale, but strip one in case the rewritten path leaks through.
  const first = raw.split("/")[1];
  return <NavLinks path={locales.includes(first) ? raw.slice(first.length + 1) || "/" : raw} />;
}

/** The nav without a current item: the prerendered shell, until the path is known. */
export function NavLinks({ path }: { path?: string }) {
  const { t } = useI18n();
  const isCurrent = (href: string) =>
    path !== undefined && (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

  return (
    <nav className="-mx-4 order-last flex w-[calc(100%+2rem)] gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:order-none lg:mx-0 lg:w-auto lg:overflow-visible lg:p-0">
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
          </Link>
        );
      })}
    </nav>
  );
}
