"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Megaphone } from "lucide-react";
import { PINNED_ANNOUNCEMENTS_LIMIT, type AnnouncementView } from "@/lib/announcements";
import { useI18n } from "@/lib/i18n/client";
import { Badge, Card, Dot, btn } from "@/components/ui";

type Props = {
  announcements: readonly AnnouncementView[];
  /** Staff see an audience badge on every Announcement; Student accounts see Group/Club badges. */
  showAllAudienceBadges: boolean;
};

export function PinnedAnnouncements({ announcements, showAllAudienceBadges }: Props) {
  const { t, f } = useI18n();
  const [showAll, setShowAll] = useState(false);

  if (announcements.length === 0) return null;

  const canFold = announcements.length > PINNED_ANNOUNCEMENTS_LIMIT;
  const visible = canFold && !showAll ? announcements.slice(0, PINNED_ANNOUNCEMENTS_LIMIT) : announcements;

  return (
    <Card className="!p-0 overflow-hidden" aria-label={t("announcements.sectionTitle")}>
      <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-xs font-bold tracking-wide text-mute uppercase">
          <Megaphone aria-hidden className="size-3.5 text-pine" />
          {t("announcements.sectionTitle")}
        </h2>
      </header>

      <ul className="divide-y divide-line">
        {visible.map((item) => (
          <li key={item.id} className="px-4 py-3.5">
            <article id={`announcement-${item.id}`} className="flex flex-col gap-1.5 scroll-mt-20">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-ink">{item.title}</h3>
                <AudienceBadge item={item} showAllAudienceBadges={showAllAudienceBadges} />
              </div>

              <AnnouncementBody body={item.body} />

              <p
                className="text-xs tabular-nums text-mute"
                title={f.dateTime(item.createdAt)}
              >
                {t("announcements.postedMeta", {
                  author: item.authorName ?? t("announcements.deletedAuthor"),
                  time: f.dateTime(item.createdAt),
                })}
              </p>
            </article>
          </li>
        ))}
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

  if (item.audienceType === "group" && item.group) {
    const label =
      item.group.kind === "club"
        ? t("announcements.clubBadge", { name: item.group.name })
        : t("announcements.groupBadge", { name: item.group.name });
    return (
      <Badge tone="slate">
        <span className="inline-flex items-center gap-1.5">
          <Dot color={item.group.color} />
          {label}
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

function AnnouncementBody({ body }: { body: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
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
          onClick={() => setExpanded((prev) => !prev)}
          className="cursor-pointer text-xs font-semibold text-pine hover:underline"
        >
          {expanded ? t("announcements.showLess") : t("announcements.readMore")}
        </button>
      )}
    </div>
  );
}
