"use client";

import Link from "next/link";
import {
  CircleUser,
  House,
  Inbox,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { APP_NAME } from "@/lib/app-name";
import type { I18n } from "@/lib/i18n/core";
import type { CoreNavIcon, ManifestIcon, ShellNavBadge, ShellNavItem } from "@/lib/module-manifest";
import { Tip } from "@/components/ui/tooltip";

export const CORE_ICONS: Record<CoreNavIcon, ManifestIcon> = {
  home: <House />,
  inbox: <Inbox />,
  settings: <Settings />,
  admin: <ShieldCheck />,
  account: <CircleUser />,
};

export function navItemIcon(item: ShellNavItem): ManifestIcon {
  return item.coreIcon ? CORE_ICONS[item.coreIcon] : item.icon;
}

export function resolveBadge(badge: ShellNavBadge | null, t: I18n["t"]): { n: number; label: string } | null {
  if (!badge) return null;
  if ("label" in badge) return badge;
  return { n: badge.n, label: t(badge.labelKey, { count: badge.n }) };
}

/** Wraps an icon without cloneElement (manifest icons can be lazy client references). */
export function NavIcon({
  icon,
  current,
  size = "md",
  className = "",
}: {
  icon: ManifestIcon;
  current?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const sizeCls =
    size === "lg" ? "[&_svg]:size-6" : size === "sm" ? "[&_svg]:size-4" : "[&_svg]:size-5";
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center ${sizeCls} ${
        current ? "text-ink-strong [&_svg]:stroke-[2.35]" : "[&_svg]:stroke-[1.9]"
      } ${className}`}
    >
      {icon}
    </span>
  );
}

export function Wordmark({ href }: { href: string }) {
  return (
    <Link href={href} className="rounded-sm px-1 text-xl font-bold tracking-[-0.01em] text-pine">
      {APP_NAME}
    </Link>
  );
}

export function CountPill({ n, label }: { n: number; label: string }) {
  return (
    <Tip label={label} describe>
      <span
        className="inline-flex min-w-5 items-center justify-center rounded-full bg-warn-soft px-1.5 py-px text-[0.6875rem] leading-4 font-bold text-warn"
      >
        {n}
        <span className="sr-only"> · {label}</span>
      </span>
    </Tip>
  );
}
