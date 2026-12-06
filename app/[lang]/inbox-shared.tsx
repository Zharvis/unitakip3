// Shared Server Components for the Staff (/inbox) and Student (/me/inbox) inbox and
// notification settings routes. Each shell's route paths and page guard (`requireStaff` /
// `requireStudent`) are derived from `shell`; mutations go through `app/[lang]/inbox-actions.ts`.
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Settings } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { dismissAnnouncementAction } from "@/lib/announcement-actions";
import { listAnnouncements } from "@/lib/announcements-server";
import { requireStaff, requireStudent } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import type { Shell } from "@/lib/module-manifest";
import { buildNotificationSettingsGroups, type InboxItemView } from "@/lib/notifications";
import {
  getVapidPublicKey,
  listInbox,
  listNotificationPreferences,
  unreadCount,
  type InboxFilter,
} from "@/lib/notifications-server";
import { firstParam } from "@/lib/search-params";
import { InboxView } from "@/components/inbox-view";
import { NotificationSettingsView } from "@/components/notification-settings-view";
import { PinnedAnnouncements } from "@/components/pinned-announcements";
import { ListSkeleton } from "@/components/skeleton";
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
    settingsHref: "/inbox/settings",
    requireViewer: requireStaff,
  },
  student: {
    basePath: "/me/inbox",
    settingsHref: "/me/inbox/settings",
    requireViewer: requireStudent,
  },
} as const;

type SharedInboxPageProps = {
  searchParams: SearchParams;
  shell: Shell;
  headerAction?: ReactNode;
  announcementActions?: AnnouncementActions;
};

export async function SharedInboxPage(props: SharedInboxPageProps) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("inbox.title")}>{props.headerAction}</PageHeader>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={8} />}>
        <SharedInboxContent {...props} />
      </Suspense>
    </>
  );
}

async function SharedInboxContent({
  searchParams,
  shell,
  announcementActions,
}: SharedInboxPageProps) {
  const { basePath, settingsHref, requireViewer } = SHELL_CONFIG[shell];
  const sp = await searchParams;
  const filter: InboxFilter = firstParam(sp.filter) === "unread" ? "unread" : "all";
  const page = Math.max(1, Number.parseInt(firstParam(sp.page) ?? "1", 10) || 1);

  const [{ supabase }, i18n] = await Promise.all([requireViewer(), getI18n()]);
  const [{ items, hasNext }, unreadTotal, announcements] = await Promise.all([
    listInbox(supabase, { filter, page }),
    unreadCount(supabase),
    page === 1 ? listAnnouncements(supabase, { student: shell === "student" }) : Promise.resolve([]),
  ]);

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
    };
  });

  const pinned =
    page === 1 && announcements.length > 0 ? (
      <PinnedAnnouncements
        announcements={announcements}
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
      pinned={pinned}
      headerActions={
        <Link href={settingsHref} className={btn.ghost}>
          <Settings aria-hidden />
          {i18n.t("inbox.settingsLink")}
        </Link>
      }
    />
  );
}

type SharedNotificationSettingsPageProps = {
  shell: Shell;
};

export async function SharedNotificationSettingsPage(props: SharedNotificationSettingsPageProps) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("inbox.settings.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <SharedNotificationSettingsContent {...props} />
      </Suspense>
    </>
  );
}

async function SharedNotificationSettingsContent({ shell }: SharedNotificationSettingsPageProps) {
  const { basePath, requireViewer } = SHELL_CONFIG[shell];
  const [{ supabase }, i18n] = await Promise.all([requireViewer(), getI18n()]);
  const overrides = await listNotificationPreferences(supabase);
  const groups = buildNotificationSettingsGroups(notifications, shell, overrides, i18n);

  return (
    <NotificationSettingsView
      backHref={basePath}
      vapidPublicKey={getVapidPublicKey()}
      groups={groups}
    />
  );
}
