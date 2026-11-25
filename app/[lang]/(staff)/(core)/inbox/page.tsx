import { requireStaff } from "@/lib/auth";
import { pageTitle } from "@/lib/i18n/server";
import { SharedInboxPage } from "@/app/[lang]/inbox-shared";
import { markAllReadAction, markReadAction, markUnreadAction } from "./actions";

export const generateMetadata = pageTitle("inbox.title");

type Props = PageProps<"/[lang]/inbox">;

export default function StaffInboxPage({ searchParams }: Props) {
  return (
    <SharedInboxPage
      searchParams={searchParams}
      basePath="/inbox"
      settingsHref="/inbox/settings"
      requireSupabase={requireStaff}
      actions={{
        onMarkRead: markReadAction,
        onMarkUnread: markUnreadAction,
        onMarkAllRead: markAllReadAction,
      }}
    />
  );
}
