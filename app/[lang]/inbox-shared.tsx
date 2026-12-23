// Shared Server Components for the Staff (/inbox), Student (/me/inbox) and Guest (/guest/inbox) inbox
// routes (notification settings are a section of Settings, /settings#notifications). Each shell's route
// path and page guard (`requireStaff` / `requireStudent` / `requireGuest`) are derived from `shell`; mutations go through `app/[lang]/inbox-actions.ts`.
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Settings } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { dismissAnnouncementAction } from "@/lib/announcement-actions";
import { announcementSettleKey } from "@/lib/announcements";
import { listAnnouncements } from "@/lib/announcements-server";
import { requireGuest, requireStaff, requireStudent } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { ANNOUNCEMENT_POSTED_KIND, type InboxItemView } from "@/lib/notifications";
import {
  listInbox,
  unreadCount,
  type InboxFilter,
} from "@/lib/notifications-server";
import { firstParam } from "@/lib/search-params";
import { InboxView } from "@/components/inbox-view";
import { PinnedAnnouncements } from "@/components/pinned-announcements";
import { ListSkeleton } from "@/components/skeleton";
import { ToastHost } from "@/components/toast-host";
import { PageHeader, btn } from "@/components/ui";
import { notifications } from "@/modules/registry";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type AnnouncementActions = {
  onEdit: (prev: ActionState, form: FormData) => Promise<ActionState>;
  onDelete: (prev: ActionState, form: FormData) => Promise<ActionState>;
};

const SHELL_CONFIG = {
  staff: {
    basePath: "/inbox",
    requireViewer: requireStaff,
  },
  student: {
    basePath: "/me/inbox",
    requireViewer: requireStudent,
  },
  guest: {
    basePath: "/guest/inbox",
    requireViewer: requireGuest,
  },
} as const;

type SharedInboxPageProps = {
  searchParams: SearchParams;
  shell: keyof typeof SHELL_CONFIG;
  headerAction?: ReactNode;
  announcementActions?: AnnouncementActions;
};

export async function SharedInboxPage(props: SharedInboxPageProps) {
  const { t } = await getI18n();
  // The messages after posting, editing or removing an Announcement.
  return (
    <ToastHost>
      <PageHeader title={t("inbox.title")}>{props.headerAction}</PageHeader>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={8} />}>
        <SharedInboxContent {...props} />
      </Suspense>
    </ToastHost>
  );
}

async function SharedInboxContent({
  searchParams,
  shell,
  announcementActions,
}: SharedInboxPageProps) {
  const { basePath, requireViewer } = SHELL_CONFIG[shell];
  const sp = await searchParams;
  const filter: InboxFilter = firstParam(sp.filter) === "unread" ? "unread" : "all";
  const page = Math.max(1, Number.parseInt(firstParam(sp.page) ?? "1", 10) || 1);

  const [{ supabase }, i18n] = await Promise.all([requireViewer(), getI18n()]);
  // On every page: their Notifications are left out of the list, as each is pinned above it.
  // Guests read no Announcements (ADR 0021).
  const announcements = shell === "guest" ? [] : await listAnnouncements(supabase, { student: shell === "student" });
  const [{ items, hasNext }, unreadTotal] = await Promise.all([
    listInbox(supabase, { filter, page, except: announcements.map((a) => announcementSettleKey(a.id)) }),
    unreadCount(supabase),
  ]);
  const now = new Date().toISOString();

  const viewItems: InboxItemView[] = items.map((row) => {
    const copy = notifications.formatInbox(row, i18n);
    return {
      id: row.id,
      title: copy.title,
      body: copy.body,
      link: row.link,
      createdAt: row.created_at,
      isRead: row.read_at !== null,
      isSettled: row.settled_at !== null,
      isAnnouncement: row.module === "core" && row.kind === ANNOUNCEMENT_POSTED_KIND.id,
    };
  });

  const pinned =
    // Kept on page 1 with none left, so removing the last one finishes in place.
    page === 1 && shell !== "guest" ? (
      <PinnedAnnouncements
        announcements={announcements}
        now={now}
        showAllAudienceBadges={shell === "staff"}
        onEdit={announcementActions?.onEdit}
        onDelete={announcementActions?.onDelete}
        onDismiss={shell === "student" ? dismissAnnouncementAction : undefined}
      />
    ) : undefined;

  return (
    <InboxView
      basePath={basePath}
      filter={filter}
      page={page}
      hasNext={hasNext}
      unreadTotal={unreadTotal}
      items={viewItems}
      now={now}
      seenAnnouncements={page === 1 ? announcements.map((a) => a.id) : undefined}
      pinned={pinned}
      headerActions={
        <Link href="/settings#notifications" className={btn.ghost}>
          <Settings aria-hidden />
          {i18n.t("inbox.settingsLink")}
        </Link>
      }
    />
  );
}
