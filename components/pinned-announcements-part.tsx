// The Core's part of a Student account's Home (ADR 0012): its pinned Announcements, under any
// open Roll calls. Dismissing one here dismisses it in the inbox too, as both read the same list.
import { dismissAnnouncementAction } from "@/lib/announcement-actions";
import { listAnnouncements } from "@/lib/announcements-server";
import type { Supabase } from "@/lib/supabase";
import { staffHomePart } from "@/lib/staff-home";
import { studentHomePart } from "@/lib/student-home";
import { PinnedAnnouncements } from "@/components/pinned-announcements";

/** The pinned Announcements a Home shows (a Student account's own with `student`), or null for none. */
async function loadPinned({ supabase, now }: { supabase: Supabase; now: Date }, options?: { student: true }) {
  const announcements = await listAnnouncements(supabase, options);
  return announcements.length > 0 ? { announcements, now: now.toISOString() } : null;
}

export const pinnedAnnouncementsPart = studentHomePart({
  id: "pinned-announcements",
  column: "main",
  order: 20,
  load: (ctx) => loadPinned(ctx, { student: true }),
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
  load: (ctx) => loadPinned(ctx),
  Part: ({ data }) => <PinnedAnnouncements announcements={data.announcements} now={data.now} showAllAudienceBadges />,
});
