import { requireStudent } from "@/lib/auth";
import { pageTitle } from "@/lib/i18n/server";
import { SharedInboxPage } from "@/app/[lang]/inbox-shared";
import { markAllReadAction, markReadAction, markUnreadAction } from "./actions";

export const generateMetadata = pageTitle("inbox.title");

type Props = PageProps<"/[lang]/me/inbox">;

export default function StudentInboxPage({ searchParams }: Props) {
  return (
    <SharedInboxPage
      searchParams={searchParams}
      shell="student"
      basePath="/me/inbox"
      settingsHref="/me/inbox/settings"
      requireSupabase={requireStudent}
      actions={{
        onMarkRead: markReadAction,
        onMarkUnread: markUnreadAction,
        onMarkAllRead: markAllReadAction,
      }}
    />
  );
}
