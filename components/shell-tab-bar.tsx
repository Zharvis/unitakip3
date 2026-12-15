"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n/client";
import type { TabBarItem } from "@/lib/module-manifest";
import { CORE_ICONS, NavIcon } from "@/components/shell-nav-parts";

/** The tab bar before the path is known: only the account menu. */
export function TabBarFallback({ account }: { account: React.ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-end px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
      <div className="pointer-events-auto grid h-14 w-14 place-items-center rounded-full bg-surface/95 shadow-[var(--shadow-lift)]">{account}</div>
    </div>
  );
}

/** One tab of the phone's bar: an icon with an accessible name, a dot when something waits; the account's is the avatar. */
export function TabBarTab({ item, account }: { item: TabBarItem; account: React.ReactNode }) {
  const { t } = useI18n();
  if (item.href === null) return <div className="flex h-11 items-center justify-center">{account}</div>;
  return (
    <Link
      href={item.href}
      aria-label={t(item.label)}
      aria-current={item.current ? "page" : undefined}
      className={`relative grid h-11 place-items-center rounded-full transition-colors ${
        item.current ? "bg-sunken text-ink-strong" : "text-mute"
      }`}
    >
      <NavIcon icon={item.coreIcon ? CORE_ICONS[item.coreIcon] : item.icon} current={item.current} size="lg" />
      {item.dot && <span data-dot aria-hidden className="absolute end-[calc(50%-1.1rem)] top-2 size-2 rounded-full bg-warn ring-2 ring-surface" />}
    </Link>
  );
}
