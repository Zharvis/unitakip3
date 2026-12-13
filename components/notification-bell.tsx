"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import {
  NOTIFICATIONS_CHANGED_EVENT,
  formatUnreadBadge,
  shouldRefreshUnread,
} from "@/lib/notifications";
import { syncAppBadge } from "@/lib/push-client";
import { Tip } from "@/components/ui/tooltip";
import { useNavSlotLayout } from "@/components/nav-slot-layout";

type Props = {
  href: "/inbox" | "/me/inbox";
  initialCount: number;
  /** false: prerendered Suspense fallback (never reads the path or attaches listeners). */
  live?: boolean;
};

/**
 * The notification bell linking to the viewer's inbox (`/inbox` or `/me/inbox`).
 * Hides the badge at 0, shows exact counts up to 99, caps at `99+`, refreshes on window focus /
 * visibilitychange (throttled to 30s), and updates immediately after inbox mutations.
 */
export function NotificationBell({ live = true, ...props }: Props) {
  if (!live) return <BellButton href={props.href} count={0} current={false} />;
  return <LiveNotificationBell {...props} />;
}

function LiveNotificationBell({ href, initialCount }: { href: "/inbox" | "/me/inbox"; initialCount: number }) {
  const path = useAppPath();
  const current = path === href || path.startsWith(`${href}/`);
  // Keep client-fetched overrides keyed to `initialCount` so fresh server renders win cleanly.
  const [override, setOverride] = useState<{ base: number; count: number } | null>(null);
  const count = override && override.base === initialCount ? override.count : initialCount;
  const lastFetchedRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    lastFetchedRef.current = Date.now();
  }, [initialCount]);

  useEffect(() => {
    void syncAppBadge(count);
  }, [count]);

  const refreshCount = useCallback(
    async (force: boolean) => {
      const now = Date.now();
      if (!force && !shouldRefreshUnread(lastFetchedRef.current, now)) return;
      if (!force && inFlightRef.current) return;

      inFlightRef.current = true;
      lastFetchedRef.current = now;
      try {
        const res = await fetch("/api/notifications/unread-count", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { count?: unknown };
        if (typeof body.count === "number" && Number.isFinite(body.count)) {
          setOverride({ base: initialCount, count: body.count });
        }
      } catch {
        // Ignore transient offline/network errors; the next focus or navigation will retry.
      } finally {
        inFlightRef.current = false;
      }
    },
    [initialCount],
  );

  useEffect(() => {
    const onFocus = () => {
      void refreshCount(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refreshCount(false);
    };
    const onChanged = () => {
      void refreshCount(true);
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    };
  }, [refreshCount]);

  return <BellButton href={href} count={count} current={current} />;
}

function BellButton({ href, count, current }: { href: string; count: number; current: boolean }) {
  const { t } = useI18n();
  const layout = useNavSlotLayout();
  const badge = formatUnreadBadge(count);
  const label = count > 0 ? t("inbox.bellUnread", { count }) : t("inbox.bellLabel");

  // At the bottom of the sidebar: a full-width row like the sidebar's links, named, with the count.
  if (layout === "row") {
    return (
      <Link
        href={href}
        aria-current={current ? "page" : undefined}
        aria-label={label}
        className={`flex h-10 w-full min-w-0 items-center gap-3 rounded-[0.625rem] px-3 text-sm transition-colors [&_svg]:size-5 [&_svg]:shrink-0 ${
          current ? "bg-sunken font-bold text-ink-strong" : "font-semibold text-ink hover:bg-sunken"
        }`}
      >
        <Bell aria-hidden strokeWidth={current ? 2.35 : 1.9} className={current ? "" : "text-mute"} />
        <span className="min-w-0 flex-1 truncate">{t("inbox.bellLabel")}</span>
        {badge && (
          <span
            aria-hidden
            className="inline-flex min-w-5 items-center justify-center rounded-full bg-warn-soft px-1.5 py-px text-[0.6875rem] leading-4 font-bold text-warn"
          >
            {badge}
          </span>
        )}
      </Link>
    );
  }

  return (
    <Tip label={label}>
      <Link
        href={href}
        aria-current={current ? "page" : undefined}
        aria-label={label}
        className={`relative grid size-10 shrink-0 place-items-center rounded-full transition-colors [&_svg]:size-5 ${
          current ? "bg-sunken text-ink-strong" : "text-ink hover:bg-sunken"
        }`}
      >
        <Bell aria-hidden strokeWidth={current ? 2.4 : 2} />
        {badge && (
          <span
            aria-hidden
            className="absolute -end-0.5 -top-0.5 min-w-[1.125rem] rounded-full bg-warn-soft px-1 text-center text-[0.6875rem] leading-4 font-bold text-warn ring-2 ring-chrome"
          >
            {badge}
          </span>
        )}
      </Link>
    </Tip>
  );
}
