// The Core's part of a Student account's Home (ADR 0012): its pinned Announcements, under any
// open Roll calls. Dismissing one here dismisses it in the inbox too, as both read the same list.
import { dismissAnnouncementAction } from "@/lib/announcement-actions";
import { listAnnouncements } from "@/lib/announcements-server";
import { staffHomePart } from "@/lib/staff-home";
import { studentHomePart } from "@/lib/student-home";
import { PinnedAnnouncements } from "@/components/pinned-announcements";

export const pinnedAnnouncementsPart = studentHomePart({
  id: "pinned-announcements",
  column: "main",
  order: 20,
  async load({ supabase, now }) {
    const announcements = await listAnnouncements(supabase, { student: true });
    return announcements.length > 0 ? { announcements, now: now.toISOString() } : null;
  },
  Part: ({ data }) => (
    <PinnedAnnouncements
      announcements={data.announcements}
      now={data.now}
      showAllAudienceBadges={false}
      onDismiss={dismissAnnouncementAction}
    />
  ),
});

/** The staff variant (order 20 on staff Home): every active Announcement, badged by audience, read-only (editing stays in the inbox). */
export const staffPinnedAnnouncementsPart = staffHomePart({
  id: "pinned-announcements",
  order: 20,
  async load({ supabase, now }) {
    const announcements = await listAnnouncements(supabase);
    return announcements.length > 0 ? { announcements, now: now.toISOString() } : null;
  },
  Part: ({ data }) => <PinnedAnnouncements announcements={data.announcements} now={data.now} showAllAudienceBadges />,
});
