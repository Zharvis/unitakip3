"use client";

import Link from "next/link";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { useI18n } from "@/lib/i18n/client";
import type { NavArea, ShellNavItem } from "@/lib/module-manifest";
import { Tip } from "@/components/ui/tooltip";
import { NavIcon, navItemIcon, resolveBadge } from "@/components/shell-nav-parts";
import { SidebarLink } from "@/components/shell-sidebar";

const railItem =
  "flex w-full flex-col items-center gap-0.5 rounded-[0.625rem] px-0.5 py-2 text-[0.6875rem] leading-tight transition-colors";
const railState = (current: boolean) =>
  current ? "font-bold text-ink-strong" : "font-semibold text-mute hover:bg-sunken hover:text-ink";

function RailBody({ item, label }: { item: ShellNavItem; label: string }) {
  const { t } = useI18n();
  const badge = resolveBadge(item.count, t);
  return (
    <>
      <span className={`relative inline-flex h-8 w-11 items-center justify-center rounded-full ${item.current ? "bg-sunken" : ""}`}>
        <NavIcon icon={navItemIcon(item)} current={item.current} />
        {badge && (
          <span className="absolute -top-0.5 end-0.5 rounded-full bg-warn-soft px-1 text-[0.625rem] leading-3.5 font-bold text-warn ring-2 ring-chrome">
            {badge.n}
            <span className="sr-only"> · {badge.label}</span>
          </span>
        )}
      </span>
      {/* A few short lines rather than a cut-off label: the rail has the height, not the width. */}
      <span className="line-clamp-3 max-w-full text-center break-words">{label}</span>
    </>
  );
}

/** A flat entry of the rail: Home, Administration, a Student account's page. */
export function RailLink({ item }: { item: ShellNavItem }) {
  const { t } = useI18n();
  const label = t(item.label);
  return (
    <Tip label={label} truncated>
      <Link
        href={item.href}
        aria-current={item.current ? "page" : undefined}
        className={`${railItem} ${railState(item.current)}`}
      >
        <RailBody item={item} label={label} />
      </Link>
    </Tip>
  );
}

/** An area in the rail: its icon, with a flyout of its pages on hover and on keyboard focus. */
export function RailArea({ area }: { area: NavArea }) {
  const { t } = useI18n();
  if (area.pages.length === 0) return <RailLink item={area} />;
  return (
    <HoverCard delay={100} closeDelay={150}>
      <HoverCardTrigger
        href={area.href}
        render={<Link href={area.href} />}
        className={`${railItem} ${railState(area.current)}`}
      >
        <RailBody item={area} label={t(area.label)} />
      </HoverCardTrigger>
      <HoverCardContent aria-label={t("nav.pagesOf", { area: t(area.label) })} className="w-56">
        <ul className="flex flex-col gap-0.5">
          {area.pages.map((page) => (
            <li key={page.key}>
              <SidebarLink item={page} />
            </li>
          ))}
        </ul>
      </HoverCardContent>
    </HoverCard>
  );
}
