"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Calendar, ChevronDown, ChevronUp, Megaphone, Pencil, Trash2, X } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { callAction } from "@/lib/call-action";
import {
  FOCUS_ANNOUNCEMENT_EVENT,
  PINNED_ANNOUNCEMENTS_LIMIT,
  isAnnouncementEdited,
  parseAnnouncementHash,
  type AnnouncementView,
} from "@/lib/announcements";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import {
  EditAnnouncementDialog,
  RemoveAnnouncementDialog,
} from "@/components/announcement-dialogs";
import {
  AnnouncementAudienceBadge,
  type AnnouncementFormAction,
} from "@/components/announcement-form-fields";
import { RelativeTime } from "@/components/relative-time";
import { Badge, Card, Notice } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";

const HIGHLIGHT_DURATION_MS = 2200;
const CLAMP_LINES = 4;

type Props = {
  announcements: readonly AnnouncementView[];
  /** Staff see an audience badge on every Announcement; Student accounts see Group/Club badges. */
  showAllAudienceBadges: boolean;
  /** Staff-only edit action; omitted for Student accounts. */
  onEdit?: AnnouncementFormAction;
  /** Staff-only delete action; omitted for Student accounts. */
  onDelete?: AnnouncementFormAction;
  /** Dismisses one for the viewer alone (Student accounts), wherever it is pinned for them. */
  onDismiss?: (id: number) => Promise<ActionState>;
  /** When the server rendered the page, so "5 min ago" renders the same on both sides. */
  now?: string;
};

export function PinnedAnnouncements({
  announcements,
  showAllAudienceBadges,
  onEdit,
  onDelete,
  onDismiss,
  now,
}: Props) {
  const { t, f } = useI18n();
  const [dismissing, startDismiss] = useTransition();
  const [dismissError, setDismissError] = useState<Message | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<number>>(() => new Set());
  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const [pendingScroll, setPendingScroll] = useState<{ id: number; seq: number } | null>(null);
  const [editingItem, setEditingItem] = useState<AnnouncementView | null>(null);
  const [removingItem, setRemovingItem] = useState<AnnouncementView | null>(null);

  const announcementsRef = useRef(announcements);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    announcementsRef.current = announcements;
  }, [announcements]);

  useEffect(() => {
    const focusTarget = (id: number) => {
      const index = announcementsRef.current.findIndex((a) => a.id === id);
      if (index === -1) return;

      if (index >= PINNED_ANNOUNCEMENTS_LIMIT) {
        setShowAll(true);
      }
      setExpandedIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      setHighlightedId(id);
      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedId((current) => (current === id ? null : current));
        highlightTimerRef.current = null;
      }, HIGHLIGHT_DURATION_MS);
      setPendingScroll((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }));
    };

    const handleHashChange = () => {
      const id = parseAnnouncementHash(window.location.hash);
      if (id !== null) focusTarget(id);
    };

    const handleFocusEvent = (event: Event) => {
      const id = (event as CustomEvent<number>).detail;
      if (typeof id === "number") focusTarget(id);
    };

    const rafId = window.requestAnimationFrame(handleHashChange);
    window.addEventListener("hashchange", handleHashChange);
    window.addEventListener(FOCUS_ANNOUNCEMENT_EVENT, handleFocusEvent);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("hashchange", handleHashChange);
      window.removeEventListener(FOCUS_ANNOUNCEMENT_EVENT, handleFocusEvent);
      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!pendingScroll) return;
    const el = document.getElementById(`announcement-${pendingScroll.id}`);
    if (!el) return;
    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
  }, [pendingScroll]);

  const canFold = announcements.length > PINNED_ANNOUNCEMENTS_LIMIT;
  const visible = canFold && !showAll ? announcements.slice(0, PINNED_ANNOUNCEMENTS_LIMIT) : announcements;

  function dismiss(id: number) {
    if (!onDismiss) return;
    setDismissError(null);
    startDismiss(async () => {
      const res = await callAction(() => onDismiss(id));
      if (res?.error) setDismissError(res.error);
    });
  }

  const dismissErrorText = dismissError ? t(dismissError.key, dismissError.values) : null;

  function toggleExpanded(id: number) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <>
      {/* Without any, only the dialogs stay: removing the last one still finishes (and says so). */}
      {announcements.length > 0 && (
        <Card id="announcements" className="!p-0 overflow-hidden scroll-mt-20" aria-label={t("announcements.sectionTitle")}>
          <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink-strong">
              <Megaphone aria-hidden className="size-4 text-mute" />
              {t("announcements.sectionTitle")}
            </h2>
          </header>

          {dismissErrorText && (
            <div className="px-4 pt-3">
              <Notice tone="red">{dismissErrorText}</Notice>
            </div>
          )}

          <ul className="divide-y divide-line">
            {visible.map((item) => {
              const edited = isAnnouncementEdited(item);
              return (
                <li
                  key={item.id}
                  className={`px-4 py-3.5 transition-colors duration-500 ${
                    highlightedId === item.id ? "bg-sunken" : ""
                  }`}
                >
                  <article id={`announcement-${item.id}`} className="flex flex-col gap-1.5 scroll-mt-20">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-ink">{item.title}</h3>
                        <AnnouncementAudienceBadge
                          item={item}
                          showAllAudienceBadges={showAllAudienceBadges}
                        />
                        {showAllAudienceBadges && item.showUntil && (
                          <Badge tone="slate">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Calendar aria-hidden className="size-3.5" />
                              {t("announcements.untilBadge", { date: f.isoDate(item.showUntil) })}
                            </span>
                          </Badge>
                        )}
                      </div>

                      {onDismiss && (
                        <Tip label={t("announcements.dismiss")} describe>
                          <Button
                            onClick={() => dismiss(item.id)}
                            disabled={dismissing}
                            aria-label={t("announcements.dismissNamed", { title: item.title })}
                            variant="ghostIcon"
                            className="shrink-0 -my-1 -me-1.5"
                          >
                            <X aria-hidden />
                          </Button>
                        </Tip>
                      )}

                      {(onEdit || onDelete) && (
                        <div className="flex shrink-0 items-center gap-0.5 -my-1 -me-1.5">
                          {onEdit && (
                            <Tip label={t("announcements.edit")}>
                              <Button
                                onClick={() => setEditingItem(item)}
                                aria-label={t("announcements.edit")}
                                variant="ghostIcon"
                              >
                                <Pencil aria-hidden />
                              </Button>
                            </Tip>
                          )}
                          {onDelete && (
                            <Tip label={t("announcements.remove")}>
                              <Button
                                onClick={() => setRemovingItem(item)}
                                aria-label={t("announcements.remove")}
                                variant="dangerIcon"
                              >
                                <Trash2 aria-hidden />
                              </Button>
                            </Tip>
                          )}
                        </div>
                      )}
                    </div>

                    <AnnouncementBody
                      body={item.body}
                      expanded={expandedIds.has(item.id)}
                      onToggle={() => toggleExpanded(item.id)}
                    />

                    <div className="flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-mute">
                      <RelativeTime
                        iso={item.createdAt}
                        now={now}
                        format={(time) =>
                          t("announcements.postedMeta", {
                            author: item.authorName ?? t("announcements.deletedAuthor"),
                            time,
                          })
                        }
                      />
                      {edited && (
                        <>
                          <span aria-hidden>·</span>
                          <span className="text-faint">
                            <RelativeTime
                              iso={item.updatedAt}
                              now={now}
                              format={(time) => t("announcements.editedMeta", { time })}
                            />
                          </span>
                        </>
                      )}
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>

          {canFold && (
            <div className="border-t border-line px-4 py-2">
              <Button
                onClick={() => setShowAll((prev) => !prev)}
                variant="ghost"
              >
                {showAll ? (
                  <>
                    <ChevronUp aria-hidden />
                    {t("announcements.showFewer")}
                  </>
                ) : (
                  <>
                    <ChevronDown aria-hidden />
                    {t("announcements.showAll", { count: announcements.length })}
                  </>
                )}
              </Button>
            </div>
          )}
        </Card>
      )}

      {editingItem && onEdit && (
        <EditAnnouncementDialog
          item={editingItem}
          onEdit={onEdit}
          onClose={() => setEditingItem(null)}
        />
      )}

      {removingItem && onDelete && (
        <RemoveAnnouncementDialog
          item={removingItem}
          onDelete={onDelete}
          onClose={() => setRemovingItem(null)}
        />
      )}
    </>
  );
}

function AnnouncementBody({
  body,
  expanded,
  onToggle,
}: {
  body: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLParagraphElement>(null);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      if (!expanded) {
        setOverflows(el.scrollHeight > el.clientHeight + 1);
        return;
      }
      const lineHeight = Number.parseFloat(window.getComputedStyle(el).lineHeight);
      if (Number.isFinite(lineHeight) && lineHeight > 0) {
        setOverflows(el.scrollHeight > lineHeight * CLAMP_LINES + 2);
      }
    };
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [body, expanded]);

  return (
    <div className="flex flex-col items-start gap-1">
      <p
        ref={ref}
        className={`whitespace-pre-wrap break-words text-sm text-ink ${expanded ? "" : "line-clamp-4"}`}
      >
        {body}
      </p>
      {overflows && (
        <Button
          onClick={onToggle}
          className="cursor-pointer text-xs font-semibold text-pine hover:underline"
        >
          {expanded ? t("announcements.showLess") : t("announcements.readMore")}
        </Button>
      )}
    </div>
  );
}
