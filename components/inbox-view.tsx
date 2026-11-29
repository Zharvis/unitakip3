"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type MouseEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCheck, Circle } from "lucide-react";
import type { ActionState } from "@/lib/action";
import {
  announcementHash,
  dispatchFocusAnnouncement,
  parseAnnouncementHash,
} from "@/lib/announcements";
import type { Message } from "@/lib/i18n/core";
import { useI18n } from "@/lib/i18n/client";
import { notifyNotificationsChanged, type InboxItemView } from "@/lib/notifications";
import { Badge, Card, Empty, Notice, btn } from "@/components/ui";
import {
  markAllReadAction,
  markReadAction,
  markUnreadAction,
} from "@/app/[lang]/inbox-actions";

type Props = {
  basePath: "/inbox" | "/me/inbox";
  filter: "all" | "unread";
  page: number;
  hasNext: boolean;
  unreadTotal: number;
  items: readonly InboxItemView[];
  /** Reserved area above the list for future pinned Announcements (ADR 0006). */
  pinned?: ReactNode;
  /** Optional header actions (e.g. notification settings link). */
  headerActions?: ReactNode;
};

export function InboxView({
  basePath,
  filter,
  page,
  hasNext,
  unreadTotal,
  items,
  pinned,
  headerActions,
}: Props) {
  const { t, f } = useI18n();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<Message | null>(null);

  const href = (over: { filter?: "all" | "unread"; page?: number }) => {
    const p = new URLSearchParams();
    const nextFilter = over.filter ?? filter;
    if (nextFilter === "unread") p.set("filter", "unread");
    const nextPage = over.page ?? 1;
    if (nextPage > 1) p.set("page", String(nextPage));
    const qs = p.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  function run(action: () => Promise<ActionState>, afterSuccess?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (res?.error) {
        setError(res.error);
        return;
      }
      notifyNotificationsChanged();
      afterSuccess?.();
    });
  }

  function handleOpen(e: MouseEvent<HTMLAnchorElement>, item: InboxItemView) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;

    // Same-inbox Announcement deep links on page 1: Next.js App Router does not fire native
    // `hashchange` for same-pathname links or repeat taps on the same hash, so dispatch a focus
    // event directly to PinnedAnnouncements after marking read (if unread).
    const announcementId = item.link.startsWith(`${basePath}#`) ? parseAnnouncementHash(item.link) : null;
    if (announcementId !== null && page === 1) {
      e.preventDefault();
      const focusTarget = () => {
        const hash = announcementHash(announcementId);
        if (window.location.hash !== hash) {
          window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${hash}`);
        }
        dispatchFocusAnnouncement(announcementId);
      };
      if (!item.isRead && !item.isSettled) {
        run(() => markReadAction(item.id), focusTarget);
      } else {
        focusTarget();
      }
      return;
    }

    if (!item.isRead && !item.isSettled) {
      e.preventDefault();
      run(() => markReadAction(item.id), () => router.push(item.link));
    }
  }

  const errorText = error ? ("text" in error ? error.text : t(error.key, error.values)) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="inline-flex rounded-full bg-sunken p-1 text-sm" aria-label={t("inbox.filterLabel")}>
          <Link
            href={href({ filter: "all", page: 1 })}
            aria-current={filter === "all" ? "page" : undefined}
            className={`rounded-full px-3.5 py-1 transition-all ${
              filter === "all"
                ? "bg-surface font-bold text-ink-strong shadow-[var(--shadow-card)]"
                : "font-semibold text-mute hover:text-ink"
            }`}
          >
            {t("inbox.filterAll")}
          </Link>
          <Link
            href={href({ filter: "unread", page: 1 })}
            aria-current={filter === "unread" ? "page" : undefined}
            className={`rounded-full px-3.5 py-1 transition-all ${
              filter === "unread"
                ? "bg-surface font-bold text-ink-strong shadow-[var(--shadow-card)]"
                : "font-semibold text-mute hover:text-ink"
            }`}
          >
            {t("inbox.filterUnread")}
          </Link>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btn.secondary}
            disabled={isPending || unreadTotal === 0}
            onClick={() => run(markAllReadAction)}
          >
            <CheckCheck aria-hidden />
            {t("inbox.markAllRead")}
          </button>
          {headerActions}
        </div>
      </div>

      {errorText && <Notice tone="red">{errorText}</Notice>}

      {/* Reserved slot above the list for future pinned Announcements (ADR 0006). */}
      {pinned}

      {items.length === 0 ? (
        <Card>
          <Empty>
            {page > 1
              ? t("inbox.noMore")
              : filter === "unread"
                ? t("inbox.emptyUnread")
                : t("inbox.emptyAll")}
          </Empty>
        </Card>
      ) : (
        <Card className="!p-0 overflow-hidden">
          <ul className="divide-y divide-line">
            {items.map((item) => {
              const isUnread = !item.isRead && !item.isSettled;
              return (
                <li
                  key={item.id}
                  className={`flex items-start justify-between gap-3 px-4 py-3 transition-colors ${
                    isUnread
                      ? "bg-surface-hover hover:bg-sunken"
                      : item.isSettled
                        ? "opacity-75 hover:bg-surface-hover"
                        : "hover:bg-surface-hover"
                  }`}
                >
                  <Link
                    href={item.link}
                    onClick={(e) => handleOpen(e, item)}
                    className="flex min-w-0 flex-1 items-start gap-3 focus:outline-none focus-visible:underline"
                  >
                    <span className="mt-1.5 flex size-2.5 shrink-0 items-center justify-center" aria-hidden>
                      {isUnread && <span className="size-2.5 rounded-full bg-pine" />}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-sm ${
                            isUnread
                              ? "font-bold text-ink"
                              : item.isSettled
                                ? "font-medium text-mute"
                                : "font-medium text-ink"
                          }`}
                        >
                          {item.title}
                        </span>
                        {item.isSettled && <Badge tone="slate">{t("inbox.handled")}</Badge>}
                      </span>
                      {item.body && <span className="text-sm text-mute">{item.body}</span>}
                      <span className="text-xs tabular-nums text-mute" title={f.dateTime(item.createdAt)}>
                        {f.dateTime(item.createdAt)}
                      </span>
                    </span>
                  </Link>

                  {!item.isSettled && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => run(() => (isUnread ? markReadAction(item.id) : markUnreadAction(item.id)))}
                      className={btn.ghostIcon}
                      title={isUnread ? t("inbox.markRead") : t("inbox.markUnread")}
                      aria-label={isUnread ? t("inbox.markRead") : t("inbox.markUnread")}
                    >
                      {isUnread ? <Check aria-hidden /> : <Circle aria-hidden />}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {(page > 1 || hasNext) && (
        <div className="flex justify-between gap-3">
          {page > 1 ? (
            <Link href={href({ page: page - 1 })} className={btn.secondary}>
              <ArrowLeft aria-hidden className="rtl:rotate-180" />
              {t("inbox.newer")}
            </Link>
          ) : (
            <span />
          )}
          {hasNext && (
            <Link href={href({ page: page + 1 })} className={btn.secondary}>
              {t("inbox.older")}
              <ArrowRight aria-hidden className="rtl:rotate-180" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
