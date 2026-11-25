import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/data";
import { pageTitle } from "@/lib/i18n/server";
import { NewAnnouncementButton } from "@/components/new-announcement-button";
import { SharedInboxPage } from "@/app/[lang]/inbox-shared";
import {
  createAnnouncementAction,
  deleteAnnouncementAction,
  markAllReadAction,
  markReadAction,
  markUnreadAction,
  updateAnnouncementAction,
} from "./actions";

export const generateMetadata = pageTitle("inbox.title");

type Props = PageProps<"/[lang]/inbox">;

export default function StaffInboxPage({ searchParams }: Props) {
  return (
    <SharedInboxPage
      searchParams={searchParams}
      shell="staff"
      basePath="/inbox"
      settingsHref="/inbox/settings"
      headerAction={
        <Suspense fallback={null}>
          <StaffNewAnnouncementAction />
        </Suspense>
      }
      requireSupabase={requireStaff}
      actions={{
        onMarkRead: markReadAction,
        onMarkUnread: markUnreadAction,
        onMarkAllRead: markAllReadAction,
      }}
      announcementActions={{
        onEdit: updateAnnouncementAction,
        onDelete: deleteAnnouncementAction,
      }}
    />
  );
}

async function StaffNewAnnouncementAction() {
  const { supabase } = await requireStaff();
  const groups = await getGroups(supabase);
  return <NewAnnouncementButton groups={groups} onCreate={createAnnouncementAction} />;
}
