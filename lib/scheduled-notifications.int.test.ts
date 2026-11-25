import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import type { NotificationKindMeta } from "./module-manifest";
import { createNotificationSender } from "./notification-sender";
import { cronNotificationsResponse } from "./notifications-cron";
import { listInbox, upsertPushSubscription } from "./notifications-server";
import type { PushKindLookup, PushPayload, PushSubscriptionTarget, PushTransport } from "./push-delivery";

const fx = setupFixtures();
const createdScheduleIds: number[] = [];

afterAll(async () => {
  if (createdScheduleIds.length > 0) {
    const { error } = await fx.db
      .from("scheduled_notifications")
      .delete()
      .in("id", createdScheduleIds);
    if (error) {
      throw new Error(`Failed to clean up scheduled_notifications: ${error.message}`);
    }
  }
});

const CONFIRMED: NotificationKindMeta = {
  id: "confirmed",
  shell: "student",
  label: "schedules.notifications.uniPlanConfirmed.label",
  description: "schedules.notifications.uniPlanConfirmed.description",
  pushEnabled: true,
  pushTitle: "schedules.notifications.uniPlanConfirmed.pushTitle",
  pushBody: "schedules.notifications.uniPlanConfirmed.pushBody",
};
const TEST_SOURCE = { id: "cron_test", notifications: [CONFIRMED] };
const sender = createNotificationSender(TEST_SOURCE);

const testCatalog: PushKindLookup = {
  get: (mod, kind) => (mod === TEST_SOURCE.id && kind === CONFIRMED.id ? CONFIRMED : undefined),
};

function createSpyTransport() {
  const sent: Array<{ subscription: PushSubscriptionTarget; payload: PushPayload }> = [];
  const transport: PushTransport = {
    async sendPush(subscription, payload) {
      sent.push({ subscription, payload });
      return "ok";
    },
  };
  return { transport, sent };
}

function makeCronRequest(authHeader?: string): Request {
  const headers = new Headers();
  if (authHeader !== undefined) {
    headers.set("Authorization", authHeader);
  }
  return new Request("http://localhost:3000/api/cron/notifications", {
    method: "POST",
    headers,
  });
}

describe("scheduled notifications & cron delivery", () => {
  it("schedules for future delivery without creating inbox rows early, and cancels by settle key", async () => {
    const staff = await fx.staff();
    const staffClient = await signIn(staff);

    const futureKey = `future-${randomUUID()}`;
    const future = await sender.schedule({
      kind: CONFIRMED.id,
      audience: { type: "user", userId: staff.id },
      sendAt: new Date(Date.now() + 60 * 60 * 1000),
      link: "/home",
      settleKey: futureKey,
    });
    createdScheduleIds.push(future.id);
    expect(future.status).toBe("pending");

    const dueKey = `due-${randomUUID()}`;
    const due = await sender.schedule({
      kind: CONFIRMED.id,
      audience: { type: "user", userId: staff.id },
      sendAt: new Date(Date.now() - 60 * 1000),
      link: "/home",
      settleKey: dueKey,
    });
    createdScheduleIds.push(due.id);

    // Nothing appears in inbox before delivery.
    const inboxBefore = await listInbox(staffClient);
    expect(inboxBefore.items).toHaveLength(0);

    // Cancel both before claiming.
    expect(await sender.cancel(futureKey)).toBe(1);
    expect(await sender.cancel(dueKey)).toBe(1);

    // Cron delivery does not deliver cancelled schedules.
    const { transport, sent } = createSpyTransport();
    const res = await cronNotificationsResponse(makeCronRequest("Bearer test-secret"), testCatalog, {
      supabase: fx.db,
      transport,
      cronSecret: "test-secret",
    });
    expect(res.status).toBe(200);
    const inboxAfter = await listInbox(staffClient);
    expect(inboxAfter.items).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("rejects missing, invalid, or unconfigured CRON_SECRET with 401", async () => {
    const { transport } = createSpyTransport();

    const missing = await cronNotificationsResponse(makeCronRequest(), testCatalog, {
      supabase: fx.db,
      transport,
      cronSecret: "expected-secret",
    });
    expect(missing.status).toBe(401);

    const wrong = await cronNotificationsResponse(makeCronRequest("Bearer wrong-secret"), testCatalog, {
      supabase: fx.db,
      transport,
      cronSecret: "expected-secret",
    });
    expect(wrong.status).toBe(401);

    const unset = await cronNotificationsResponse(makeCronRequest("Bearer anything"), testCatalog, {
      supabase: fx.db,
      transport,
      cronSecret: "",
    });
    expect(unset.status).toBe(401);
  });

  it("resolves audience at delivery time, delivers inbox rows and localized Web Push, and is idempotent under concurrent calls", async () => {
    const s1 = await fx.student({ firstName: "Ada" });
    const s2 = await fx.student({ firstName: "Grace" });
    const u1 = await fx.studentAccount(s1.id);
    const u2 = await fx.studentAccount(s2.id);
    const club = await fx.club("CronClub", [s1.id]);

    const u1Client = await signIn(u1);
    const u2Client = await signIn(u2);

    const endpoint2 = `https://push.example.test/${randomUUID()}`;
    await upsertPushSubscription(u2Client, {
      endpoint: endpoint2,
      p256dh: "p256dh-test-key",
      auth: "auth-test-key",
      locale: "de",
    });

    // Schedule for club when only s1 is a member, with personal data in params (must stay out of push).
    const sched = await sender.schedule({
      kind: CONFIRMED.id,
      audience: { type: "group", groupId: club.id },
      sendAt: new Date(Date.now() - 60 * 1000),
      params: { studentFirstName: s2.first_name, studentLastName: s2.last_name },
      link: "/me/week/uni-plan",
      settleKey: `club-${randomUUID()}`,
    });
    createdScheduleIds.push(sched.id);

    // Mutate membership after scheduling: remove s1, add s2.
    await fx.db.from("group_members").delete().eq("group_id", club.id).eq("student_id", s1.id);
    await fx.db.from("group_members").insert({ group_id: club.id, group_kind: "club", student_id: s2.id });

    // Fire 3 concurrent cron calls — schedule must be claimed and delivered exactly once!
    const { transport, sent } = createSpyTransport();
    const responses = await Promise.all([
      cronNotificationsResponse(makeCronRequest("Bearer my-cron-secret"), testCatalog, {
        supabase: fx.db,
        transport,
        cronSecret: "my-cron-secret",
      }),
      cronNotificationsResponse(makeCronRequest("Bearer my-cron-secret"), testCatalog, {
        supabase: fx.db,
        transport,
        cronSecret: "my-cron-secret",
      }),
      cronNotificationsResponse(makeCronRequest("Bearer my-cron-secret"), testCatalog, {
        supabase: fx.db,
        transport,
        cronSecret: "my-cron-secret",
      }),
    ]);

    for (const r of responses) {
      expect(r.status).toBe(200);
      expect(r.headers.get("cache-control")).toBe("no-store");
    }

    const bodies = (await Promise.all(responses.map((r) => r.json()))) as Array<{ delivered: number }>;
    const totalDelivered = bodies.reduce((sum, b) => sum + b.delivered, 0);
    expect(totalDelivered).toBeGreaterThanOrEqual(1);

    // s1 was removed before delivery -> 0 inbox rows; s2 was added -> exactly 1 inbox row.
    const u1Inbox = await listInbox(u1Client);
    const u2Inbox = await listInbox(u2Client);
    expect(u1Inbox.items).toHaveLength(0);
    expect(u2Inbox.items).toHaveLength(1);
    expect(u2Inbox.items[0].link).toBe("/me/week/uni-plan");

    // Web Push was sent exactly once to u2's device in German, with no student name in payload.
    const u2Pushes = sent.filter((item) => item.subscription.endpoint === endpoint2);
    expect(u2Pushes).toHaveLength(1);
    expect(u2Pushes[0].payload.link).toBe("/me/week/uni-plan");
    expect(u2Pushes[0].payload.title).toContain("Uni-Plan");
    expect(u2Pushes[0].payload.title).not.toContain(s2.first_name);
    expect(u2Pushes[0].payload.body).not.toContain(s2.first_name);
    expect(u2Pushes[0].payload.body).not.toContain(s2.last_name);
  });
});
