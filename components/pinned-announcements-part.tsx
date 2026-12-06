// The Core's part of a Student account's Home (ADR 0012): its pinned Announcements, under any
// open Roll calls. Dismissing one here dismisses it in the inbox too, as both read the same list.
import { dismissAnnouncementAction } from "@/lib/announcement-actions";
import { listAnnouncements } from "@/lib/announcements-server";
import { studentHomePart } from "@/lib/student-home";
import { PinnedAnnouncements } from "@/components/pinned-announcements";

export const pinnedAnnouncementsPart = studentHomePart({
  id: "pinned-announcements",
  column: "main",
  order: 20,
  async load({ supabase }) {
    const announcements = await listAnnouncements(supabase, { student: true });
    return announcements.length > 0 ? announcements : null;
  },
  Part: ({ data }) => (
    <PinnedAnnouncements announcements={data} showAllAudienceBadges={false} onDismiss={dismissAnnouncementAction} />
  ),
});
