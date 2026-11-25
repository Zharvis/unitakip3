import { afterAll, describe, expect, it } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import { ANNOUNCEMENT_POSTED_KIND } from "@/lib/notifications";
import { createAnnouncement } from "@/lib/announcements-server";
import { cronNotificationsResponse, deliverDueScheduledNotifications } from "@/lib/notifications-cron";
import { listInbox, unreadCount, type PushKindMeta, type PushTransport } from "@/lib/notifications-server";
import { localDayKey, nextDayKey } from "@/lib/time";

const fx = setupFixtures();
const createdAnnouncementIds: number[] = [];

afterAll(async () => {
  if (createdAnnouncementIds.length > 0) {
    const { error } = await fx.db.from("announcements").delete().in("id", createdAnnouncementIds);
    if (error) {
      throw new Error(`Failed to clean up announcements: ${error.message}`);
    }
  }
});

const resolveAnnouncementKind = (mod: string, kind: string): PushKindMeta | undefined =>
  mod === "core" && kind === ANNOUNCEMENT_POSTED_KIND.id ? ANNOUNCEMENT_POSTED_KIND : undefined;

function createNoopTransport(): PushTransport {
  return {
    async sendPush() {
      return "ok";
    },
  };
}

function makeCronRequest(authHeader: string): Request {
  return new Request("http://localhost:3000/api/cron/notifications", {
    method: "POST",
    headers: { Authorization: authHeader },
  });
}

describe("cron expiry settling for Announcements", () => {
  it("settles unread Notifications for expired Announcements during the cron pass without deleting Announcement rows", async () => {
    const author = await fx.staff();
    const otherStaff = await fx.staff();
    const student = await fx.student({ firstName: "Katherine" });
    const studentUser = await fx.studentAccount(student.id);

    const authorClient = await signIn(author);
    const otherStaffClient = await signIn(otherStaff);
    const studentClient = await signIn(studentUser);

    const today = localDayKey(new Date());
    const tomorrow = nextDayKey(today);
    const dayAfterTomorrow = nextDayKey(tomorrow);

    // Active announcement expiring today -> expires tomorrow in Berlin time.
    const activeToday = await createAnnouncement(
      authorClient,
      {
        title: "Ends tonight",
        body: "Still active today.",
        audienceType: "everyone",
        groupId: null,
        showUntil: today,
      },
      { supabase: fx.db, transport: createNoopTransport() },
    );
    createdAnnouncementIds.push(activeToday.id);

    // Indefinite announcement (show_until = null) -> never expires.
    const standing = await createAnnouncement(
      authorClient,
      {
        title: "Standing rules",
        body: "Always active.",
        audienceType: "everyone",
        groupId: null,
      },
      { supabase: fx.db, transport: createNoopTransport() },
    );
    createdAnnouncementIds.push(standing.id);

    // Before expiry: cron pass at `now()` must NOT settle today's or standing notifications.
    const resToday = await cronNotificationsResponse(
      makeCronRequest("Bearer cron-secret-125"),
      resolveAnnouncementKind,
      {
        supabase: fx.db,
        transport: createNoopTransport(),
        cronSecret: "cron-secret-125",
      },
    );
    expect(resToday.status).toBe(200);
    const bodyToday = (await resToday.json()) as {
      delivered: number;
      settledExpiredAnnouncements: number;
    };
    expect(bodyToday.settledExpiredAnnouncements).toBe(0);

    const staffUnreadBefore = await unreadCount(otherStaffClient);
    const studentUnreadBefore = await unreadCount(studentClient);
    expect(staffUnreadBefore).toBeGreaterThanOrEqual(2);
    expect(studentUnreadBefore).toBeGreaterThanOrEqual(2);

    // Run cron pass with reference instant in Berlin's next day (`tomorrow 00:05 UTC` is past Berlin midnight).
    const afterExpiry = `${tomorrow}T00:05:00Z`;
    const result = await deliverDueScheduledNotifications(resolveAnnouncementKind, {
      supabase: fx.db,
      transport: createNoopTransport(),
      now: afterExpiry,
    });
    expect(result.settledExpiredAnnouncements).toBeGreaterThanOrEqual(2);

    // Unread notifications for the expired announcement are now settled (with read_at still null),
    // reducing unread counts by 1 for each recipient.
    const expiredKey = `announcement:${activeToday.id}`;
    const standingKey = `announcement:${standing.id}`;

    expect(await unreadCount(otherStaffClient)).toBe(staffUnreadBefore - 1);
    expect(await unreadCount(studentClient)).toBe(studentUnreadBefore - 1);

    const staffInbox = (await listInbox(otherStaffClient)).items;
    const studentInbox = (await listInbox(studentClient)).items;

    const expiredStaffNotif = staffInbox.find((n) => n.settle_key === expiredKey);
    const expiredStudentNotif = studentInbox.find((n) => n.settle_key === expiredKey);
    expect(expiredStaffNotif?.settled_at).not.toBeNull();
    expect(expiredStaffNotif?.read_at).toBeNull();
    expect(expiredStudentNotif?.settled_at).not.toBeNull();
    expect(expiredStudentNotif?.read_at).toBeNull();

    // Standing (null show_until) notifications stay unsettled even two days later.
    await deliverDueScheduledNotifications(resolveAnnouncementKind, {
      supabase: fx.db,
      transport: createNoopTransport(),
      now: `${dayAfterTomorrow}T12:00:00Z`,
    });
    const standingStaffNotif = (await listInbox(otherStaffClient)).items.find(
      (n) => n.settle_key === standingKey,
    );
    expect(standingStaffNotif?.settled_at).toBeNull();

    // Critical invariant: cron MUST NOT delete expired Announcement rows!
    const { data: stillExists, error: fetchErr } = await fx.db
      .from("announcements")
      .select("id, show_until")
      .eq("id", activeToday.id)
      .maybeSingle();
    expect(fetchErr).toBeNull();
    expect(stillExists).toEqual({ id: activeToday.id, show_until: today });
  });
});
