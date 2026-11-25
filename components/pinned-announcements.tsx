"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronDown, ChevronUp, Lock, Megaphone, Pencil, Trash2 } from "lucide-react";
import type { ActionState } from "@/lib/action";
import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  FOCUS_ANNOUNCEMENT_EVENT,
  PINNED_ANNOUNCEMENTS_LIMIT,
  isAnnouncementEdited,
  parseAnnouncementHash,
  type AnnouncementView,
} from "@/lib/announcements";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AnnouncementShowUntilField } from "@/components/announcement-show-until-field";
import { Dialog } from "@/components/dialog";
import { Badge, Card, Dot, btn, input, label } from "@/components/ui";

type AnnouncementFormAction = (prev: ActionState, form: FormData) => Promise<ActionState>;

const HIGHLIGHT_DURATION_MS = 2200;

type Props = {
  announcements: readonly AnnouncementView[];
  /** Staff see an audience badge on every Announcement; Student accounts see Group/Club badges. */
  showAllAudienceBadges: boolean;
  /** Staff-only edit action; omitted for Student accounts. */
  onEdit?: AnnouncementFormAction;
  /** Staff-only delete action; omitted for Student accounts. */
  onDelete?: AnnouncementFormAction;
};

export function PinnedAnnouncements({
  announcements,
  showAllAudienceBadges,
  onEdit,
  onDelete,
}: Props) {
  const { t, f } = useI18n();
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

  if (announcements.length === 0) return null;

  const canFold = announcements.length > PINNED_ANNOUNCEMENTS_LIMIT;
  const visible = canFold && !showAll ? announcements.slice(0, PINNED_ANNOUNCEMENTS_LIMIT) : announcements;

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
      <Card className="!p-0 overflow-hidden" aria-label={t("announcements.sectionTitle")}>
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <h2 className="flex items-center gap-2 text-xs font-bold tracking-wide text-mute uppercase">
            <Megaphone aria-hidden className="size-3.5 text-pine" />
            {t("announcements.sectionTitle")}
          </h2>
        </header>

        <ul className="divide-y divide-line">
          {visible.map((item) => {
            const edited = isAnnouncementEdited(item);
            return (
              <li
                key={item.id}
                className={`px-4 py-3.5 transition-colors duration-500 ${
                  highlightedId === item.id ? "bg-pine-soft/45 ring-2 ring-inset ring-pine/50" : ""
                }`}
              >
                <article id={`announcement-${item.id}`} className="flex flex-col gap-1.5 scroll-mt-20">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-ink">{item.title}</h3>
                      <AudienceBadge item={item} showAllAudienceBadges={showAllAudienceBadges} />
                      {showAllAudienceBadges && item.showUntil && (
                        <Badge tone="slate">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Calendar aria-hidden className="size-3" />
                            {t("announcements.untilBadge", { date: f.isoDate(item.showUntil) })}
                          </span>
                        </Badge>
                      )}
                    </div>

                    {(onEdit || onDelete) && (
                      <div className="flex shrink-0 items-center gap-0.5 -my-1 -me-1.5">
                        {onEdit && (
                          <button
                            type="button"
                            onClick={() => setEditingItem(item)}
                            title={t("announcements.edit")}
                            aria-label={t("announcements.edit")}
                            className={btn.ghostIcon}
                          >
                            <Pencil aria-hidden />
                          </button>
                        )}
                        {onDelete && (
                          <button
                            type="button"
                            onClick={() => setRemovingItem(item)}
                            title={t("announcements.remove")}
                            aria-label={t("announcements.remove")}
                            className={btn.dangerIcon}
                          >
                            <Trash2 aria-hidden />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <AnnouncementBody
                    body={item.body}
                    expanded={expandedIds.has(item.id)}
                    onToggle={() => toggleExpanded(item.id)}
                  />

                  <p className="flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-mute">
                    <span title={f.dateTime(item.createdAt)}>
                      {t("announcements.postedMeta", {
                        author: item.authorName ?? t("announcements.deletedAuthor"),
                        time: f.dateTime(item.createdAt),
                      })}
                    </span>
                    {edited && (
                      <>
                        <span aria-hidden>·</span>
                        <span className="text-faint" title={f.dateTime(item.updatedAt)}>
                          {t("announcements.editedMeta", { time: f.dateTime(item.updatedAt) })}
                        </span>
                      </>
                    )}
                  </p>
                </article>
              </li>
            );
          })}
        </ul>

        {canFold && (
          <div className="border-t border-line px-4 py-2">
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className={`${btn.ghost} !px-2 !py-1 text-xs`}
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
            </button>
          </div>
        )}
      </Card>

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

function EditAnnouncementDialog({
  item,
  onEdit,
  onClose,
}: {
  item: AnnouncementView;
  onEdit: AnnouncementFormAction;
  onClose: () => void;
}) {
  const { t } = useI18n();

  return (
    <Dialog title={t("announcements.editTitle")} onClose={onClose}>
      <ActionForm
        key={item.id}
        action={onEdit}
        onSuccess={onClose}
        className="flex flex-col gap-3"
      >
        <input type="hidden" name="id" value={item.id} />

        <label className={label}>
          {t("announcements.titleLabel")}
          <input
            type="text"
            name="title"
            required
            defaultValue={item.title}
            maxLength={ANNOUNCEMENT_TITLE_MAX}
            placeholder={t("announcements.titlePlaceholder")}
            className={input}
            autoFocus
          />
        </label>

        <label className={label}>
          {t("announcements.bodyLabel")}
          <textarea
            name="body"
            required
            rows={5}
            defaultValue={item.body}
            maxLength={ANNOUNCEMENT_BODY_MAX}
            placeholder={t("announcements.bodyPlaceholder")}
            className={`${input} min-h-28 resize-y`}
          />
        </label>

        <div className="flex flex-col gap-1">
          <span className="text-xs font-bold text-mute">{t("announcements.audienceLabel")}</span>
          <div className="flex flex-wrap items-center gap-2 rounded-[0.75rem] bg-sunken px-3 py-2 text-sm text-mute">
            <Lock aria-hidden className="size-3.5 shrink-0 text-faint" />
            <AudienceBadge item={item} showAllAudienceBadges />
            <span className="text-xs text-faint">{t("announcements.audienceLockedNote")}</span>
          </div>
        </div>

        <AnnouncementShowUntilField defaultValue={item.showUntil ?? ""} />

        <div className="mt-1 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.ghost}>
            {t("common.cancel")}
          </button>
          <SubmitButton variant="primary">{t("common.save")}</SubmitButton>
        </div>
      </ActionForm>
    </Dialog>
  );
}

function RemoveAnnouncementDialog({
  item,
  onDelete,
  onClose,
}: {
  item: AnnouncementView;
  onDelete: AnnouncementFormAction;
  onClose: () => void;
}) {
  const { t } = useI18n();

  return (
    <Dialog title={t("announcements.removeTitle")} onClose={onClose}>
      <ActionForm
        key={item.id}
        action={onDelete}
        onSuccess={onClose}
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="id" value={item.id} />
        <p className="text-sm text-ink">
          {t("announcements.removeConfirm", { title: item.title })}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.ghost} autoFocus>
            {t("common.cancel")}
          </button>
          <SubmitButton variant="danger">{t("announcements.removeAction")}</SubmitButton>
        </div>
      </ActionForm>
    </Dialog>
  );
}

function AudienceBadge({
  item,
  showAllAudienceBadges,
}: {
  item: AnnouncementView;
  showAllAudienceBadges: boolean;
}) {
  const { t } = useI18n();

  if (item.audienceType === "group") {
    if (!item.group) {
      return showAllAudienceBadges ? (
        <Badge tone="slate">{t("announcements.audience.group")}</Badge>
      ) : null;
    }
    const groupLabel =
      item.group.kind === "club"
        ? t("announcements.clubBadge", { name: item.group.name })
        : t("announcements.groupBadge", { name: item.group.name });
    return (
      <Badge tone="slate">
        <span className="inline-flex items-center gap-1.5">
          <Dot color={item.group.color} />
          {groupLabel}
        </span>
      </Badge>
    );
  }

  if (!showAllAudienceBadges) return null;

  if (item.audienceType === "everyone") {
    return <Badge tone="blue">{t("announcements.audience.everyone")}</Badge>;
  }
  if (item.audienceType === "all_staff") {
    return <Badge tone="amber">{t("announcements.audience.all_staff")}</Badge>;
  }
  return <Badge tone="slate">{t("announcements.audience.all_students")}</Badge>;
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
  const [isClamped, setIsClamped] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;

    const measure = () => {
      setIsClamped(el.scrollHeight > el.clientHeight + 1);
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
      {(isClamped || expanded) && (
        <button
          type="button"
          onClick={onToggle}
          className="cursor-pointer text-xs font-semibold text-pine hover:underline"
        >
          {expanded ? t("announcements.showLess") : t("announcements.readMore")}
        </button>
      )}
    </div>
  );
}
