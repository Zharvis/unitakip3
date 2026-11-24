import Link from "next/link";
import { Suspense } from "react";
import { Settings } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { firstParam } from "@/lib/search-params";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import type { InboxItemView } from "@/lib/notifications";
import { listInbox, unreadCount, type InboxFilter } from "@/lib/notifications-server";
import { PageHeader, btn } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";
import { InboxView } from "@/components/inbox-view";
import { notifications } from "@/modules/registry";
import { markAllReadAction, markReadAction, markUnreadAction } from "./actions";

export const generateMetadata = pageTitle("inbox.title");

type Props = PageProps<"/[lang]/inbox">;

export default async function StaffInboxPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("inbox.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={8} />}>
        <StaffInbox searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function StaffInbox({ searchParams }: Pick<Props, "searchParams">) {
  const sp = await searchParams;
  const filter: InboxFilter = firstParam(sp.filter) === "unread" ? "unread" : "all";
  const page = Math.max(1, Number.parseInt(firstParam(sp.page) ?? "1", 10) || 1);

  const [{ supabase }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const [{ items, hasNext }, unreadTotal] = await Promise.all([
    listInbox(supabase, { filter, page }),
    unreadCount(supabase),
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

  return (
    <InboxView
      basePath="/inbox"
      filter={filter}
      page={page}
      hasNext={hasNext}
      unreadTotal={unreadTotal}
      items={viewItems}
      headerActions={
        <Link href="/inbox/settings" className={btn.ghost}>
          <Settings aria-hidden />
          {i18n.t("inbox.settingsLink")}
        </Link>
      }
      onMarkRead={markReadAction}
      onMarkUnread={markUnreadAction}
      onMarkAllRead={markAllReadAction}
    />
  );
}
