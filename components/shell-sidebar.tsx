"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useShortcutHint } from "@ui-sdk/react/shortcuts";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import type { NavArea, ShellNavItem } from "@/lib/module-manifest";
import { CountPill, NavIcon, navItemIcon, resolveBadge } from "@/components/shell-nav-parts";

/** The search row at the top of the sidebar: looks like a field, opens the palette. */
export function SearchRow({ onOpen, onWarm }: { onOpen: () => void; onWarm: () => void }) {
  const { t } = useI18n();
  const hint = useShortcutHint("mod+k");
  return (
    <Button
      onClick={onOpen}
      onPointerEnter={onWarm}
      onFocus={onWarm}
      aria-keyshortcuts={hint.ariaKeyshortcuts}
      data-tour="search-row"
      className="flex h-10 w-full cursor-pointer items-center gap-3 rounded-[0.625rem] bg-sunken px-3 text-sm text-mute transition-colors hover:bg-sunken-hover"
    >
      <Search aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate text-start">{t("nav.searchLabel")}</span>
      <kbd aria-hidden className="shrink-0 font-sans text-xs text-faint">
        {hint.text}
      </kbd>
    </Button>
  );
}

const rowBase = "flex h-10 min-w-0 items-center gap-3 rounded-[0.625rem] px-3 text-sm transition-colors";
const rowState = (current: boolean) =>
  current ? "bg-sunken font-bold text-ink-strong" : "font-semibold text-ink hover:bg-sunken";

/** A plain link of the sidebar: Administration, or a flat area. */
export function SidebarLink({ item, onNavigate }: { item: ShellNavItem; onNavigate?: () => void }) {
  const { t } = useI18n();
  const badge = resolveBadge(item.count, t);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={item.current ? "page" : undefined}
      className={`${rowBase} ${rowState(item.current)}`}
    >
      <NavIcon icon={navItemIcon(item)} current={item.current} className={item.current ? "" : "text-mute"} />
      <span className="min-w-0 flex-1 truncate">{t(item.label)}</span>{" "}
      {badge && <CountPill n={badge.n} label={badge.label} />}
    </Link>
  );
}

/**
 * The sidebar's areas, nothing to expand or collapse: Home, then each area as a small heading with
 * all its pages under it, its main page first. Areas without pages (a Student account's pages) are
 * plain links.
 */
export function SidebarTree({ areas, onNavigate }: { areas: readonly NavArea[]; onNavigate: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col">
      {areas.map((area) =>
        area.pages.length === 0 ? (
          <SidebarLink key={area.id} item={area} onNavigate={onNavigate} />
        ) : (
          <section key={area.id} aria-labelledby={`nav-area-${area.id}`} className="mt-4">
            <h2 id={`nav-area-${area.id}`} className="px-3 pb-1 text-[0.6875rem] font-bold tracking-wider text-mute uppercase">
              {t(area.label)}
            </h2>
            <ul className="flex flex-col gap-px">
              {area.pages.map((page) => (
                <li key={page.key}>
                  <SidebarLink item={page} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </section>
        ),
      )}
    </div>
  );
}
