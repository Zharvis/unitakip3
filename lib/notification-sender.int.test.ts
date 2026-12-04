// The Core send suite: the Notification sender and cron delivery against the local stack, with a
// stub `PushTransport` given when the sender is created. Push behaviour is tested here once, so
// Module suites don't set up their own transports.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import type { NotificationKindMeta } from "@/lib/module-manifest";
import { createNotificationSender } from "@/lib/notification-sender";
import { ANNOUNCEMENT_POSTED_KIND, coreNotifications, notificationCatalog } from "@/lib/notifications";
import { deliverDueScheduledNotifications } from "@/lib/notifications-cron";
import { listInbox, upsertPushSubscription } from "@/lib/notifications-server";
import type {
  PushPayload,
  PushSubscriptionTarget,
  PushTransport,
} from "@/lib/push-delivery";
import type { Supabase } from "@/lib/supabase";

const fx = setupFixtures();
const createdScheduleIds: number[] = [];

afterAll(async () => {
  if (createdScheduleIds.length > 0) {
    const { error } = await fx.db.from("scheduled_notifications").delete().in("id", createdScheduleIds);
    if (error) throw new Error(`Failed to clean up scheduled_notifications: ${error.message}`);
  }
});

/** A test-only source, shaped like a Module's manifest, with one kind that pushes by default. */
const PING: NotificationKindMeta = {
  id: "ping",
  shell: "staff",
  label: "schedules.notifications.uniPlanWaiting.label",
  description: "schedules.notifications.uniPlanWaiting.description",
  pushEnabled: true,
  pushTitle: "schedules.notifications.uniPlanWaiting.pushTitle",
  pushBody: "schedules.notifications.uniPlanWaiting.pushBody",
};
const testManifest = { id: "sender_test", notifications: [PING] };

function stubTransport() {
  const sent: Array<{ subscription: PushSubscriptionTarget; payload: PushPayload }> = [];
  const transport: PushTransport = {
    async sendPush(subscription, payload) {
      sent.push({ subscription, payload });
      return "ok";
    },
  };
  return { transport, sent };
}

const uniqueEndpoint = (label: string) =>
  `https://push.example/${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** A Staff member with one English push subscription, signed in. */
async function subscribedStaff() {
  const staff = await fx.staff();
  const client = await signIn(staff);
  const endpoint = uniqueEndpoint("sender");
  await upsertPushSubscription(client, { endpoint, p256dh: "k", auth: "a", locale: "en" });
  return { staff, client, endpoint };
}

describe("Notification sender", () => {
  it("sends with the bound source's module id and push metadata, through the default admin client", async () => {
    const { staff, client, endpoint } = await subscribedStaff();
    const { transport, sent } = stubTransport();
    const sender = createNotificationSender(testManifest, { transport });

    const rows = await sender.send({
      kind: PING.id,
      audience: { type: "user", userId: staff.id },
      params: { firstName: "Ada", reason: "Personal details" },
      link: "/home",
      settleKey: "ping:1",
    });

    expect(rows).toHaveLength(1);
    const inbox = (await listInbox(client)).items;
    expect(inbox.find((n) => n.id === rows[0].id)).toMatchObject({
      module: "sender_test",
      kind: "ping",
      link: "/home",
      settle_key: "ping:1",
      params: { firstName: "Ada", reason: "Personal details" },
    });
    // The push carries only the kind's fixed title, body, link, and unreadCount — never params (ADR 0005).
    expect(sent.filter((s) => s.subscription.endpoint === endpoint).map((s) => s.payload)).toEqual([
      {
        title: "Uni plan submission waiting",
        body: "A student sent a new uni plan for review.",
        link: "/home",
        unreadCount: 1,
      },
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/Ada|Personal details/);
  });

  it("delivers push only after the response", async () => {
    const { staff, endpoint } = await subscribedStaff();
    const { transport, sent } = stubTransport();
    const afterResponse: Array<() => Promise<void>> = [];
    const sender = createNotificationSender(testManifest, {
      transport,
      schedule: (task) => afterResponse.push(task),
    });

    const rows = await sender.send({ kind: PING.id, audience: { type: "user", userId: staff.id }, link: "/home" });

    expect(rows).toHaveLength(1);
    expect(sent).toEqual([]);
    await Promise.all(afterResponse.map((task) => task()));
    expect(sent.map((s) => s.subscription.endpoint)).toEqual([endpoint]);
  });

  it("creates the inbox row but skips push when VAPID is unset and no transport is given", async () => {
    const { staff, client } = await subscribedStaff();
    const afterResponse: Array<() => Promise<void>> = [];
    const sender = createNotificationSender(testManifest, { schedule: (task) => afterResponse.push(task) });

    const rows = await sender.send({ kind: PING.id, audience: { type: "user", userId: staff.id }, link: "/home" });
    // Running the post-response task must be a clean no-op (no real web-push without VAPID).
    await Promise.all(afterResponse.map((task) => task()));

    expect((await listInbox(client)).items.map((n) => n.id)).toContain(rows[0].id);
  });

  it("rejects a kind the source doesn't declare, before any database call", async () => {
    const sender = createNotificationSender(testManifest, { supabase: untouchableClient() });

    await expect(
      sender.send({ kind: "pnig", audience: { type: "all_staff" }, link: "/home" }),
    ).rejects.toThrow(/sender_test:pnig/);
  });

  it("logs an insert failure and resolves to [] without throwing", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const sender = createNotificationSender(testManifest);
      // Not a uuid: the insert RPC rejects it.
      const rows = await sender.send({
        kind: PING.id,
        audience: { type: "user", userId: "not-a-user" },
        link: "/home",
      });

      expect(rows).toEqual([]);
      expect(errors).toHaveBeenCalledWith("[notifications] send failed", expect.anything());
    } finally {
      errors.mockRestore();
    }
  });
});

describe("Scheduling through the sender", () => {
  it("rejects an undeclared kind before any database call", async () => {
    const sender = createNotificationSender(testManifest, { supabase: untouchableClient() });

    await expect(
      sender.schedule({ kind: "pnig", audience: { type: "all_staff" }, link: "/home", settleKey: "ping:x", sendAt: new Date() }),
    ).rejects.toThrow(/sender_test:pnig/);
  });

  it("schedules under the bound module id and cancels by settle key", async () => {
    const staff = await fx.staff();
    const sender = createNotificationSender(testManifest);
    const settleKey = `ping:${randomUUID()}`;

    const scheduled = await sender.schedule({
      kind: PING.id,
      audience: { type: "user", userId: staff.id },
      link: "/home",
      settleKey,
      sendAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    createdScheduleIds.push(scheduled.id);
    expect(scheduled).toMatchObject({ module: "sender_test", kind: "ping", settle_key: settleKey, status: "pending" });

    expect(await sender.cancel(settleKey)).toBe(1);
    const { data } = await fx.db.from("scheduled_notifications").select("status").eq("id", scheduled.id).single();
    expect(data?.status).toBe("cancelled");
  });

  it("throws when scheduling fails", async () => {
    const sender = createNotificationSender(testManifest);

    await expect(
      sender.schedule({
        kind: PING.id,
        audience: { type: "user", userId: "not-a-user" },
        link: "/home",
        settleKey: `ping:${randomUUID()}`,
        sendAt: new Date(),
      }),
    ).rejects.toThrow();
  });
});

describe("Settling through the sender", () => {
  it("settles only the bound module's unsettled Notifications for settleKey and is idempotent", async () => {
    const staff1 = await fx.staff();
    const staff2 = await fx.staff();
    const s1Client = await signIn(staff1);
    const s2Client = await signIn(staff2);
    const key = `shared:${randomUUID()}`;

    const senderA = createNotificationSender(testManifest);
    const senderB = createNotificationSender({ id: "other_sender_test", notifications: [PING] });

    const [a1] = await senderA.send({ kind: PING.id, audience: { type: "user", userId: staff1.id }, link: "/home", settleKey: key });
    const [a2] = await senderA.send({ kind: PING.id, audience: { type: "user", userId: staff2.id }, link: "/home", settleKey: key });
    const [b1] = await senderB.send({ kind: PING.id, audience: { type: "user", userId: staff1.id }, link: "/home", settleKey: key });

    expect(await senderA.settle(key)).toBe(2);
    expect(await senderA.settle(key)).toBe(0);

    const s1Items = (await listInbox(s1Client)).items;
    const s2Items = (await listInbox(s2Client)).items;
    expect(s1Items.find((n) => n.id === a1.id)).toMatchObject({ read_at: null, settled_at: expect.any(String) });
    expect(s2Items.find((n) => n.id === a2.id)).toMatchObject({ read_at: null, settled_at: expect.any(String) });
    // Another module using the same settle key stays untouched.
    expect(s1Items.find((n) => n.id === b1.id)?.settled_at).toBeNull();
  });

  it("logs a settle failure and resolves to 0 without throwing", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const sender = createNotificationSender(testManifest, { supabase: untouchableClient() });

      expect(await sender.settle("ping:err")).toBe(0);
      expect(errors).toHaveBeenCalledWith("[notifications] settle failed", expect.objectContaining({
        module: "sender_test",
        settleKey: "ping:err",
      }));
    } finally {
      errors.mockRestore();
    }
  });
});

describe("Cron delivery", () => {
  /** A catalog shaped like the Module registry's, knowing only the Core's kinds. */
  const catalog = notificationCatalog(coreNotifications, []);
  const due = () => new Date(Date.now() - 1000);

  it("produces the same push copy for a kind as an immediate send, delivered inline", async () => {
    const { staff, endpoint } = await subscribedStaff();
    const { transport, sent } = stubTransport();
    const sender = createNotificationSender(coreNotifications, { transport });
    const input = {
      kind: ANNOUNCEMENT_POSTED_KIND.id,
      audience: { type: "user", userId: staff.id } as const,
      params: { title: "Fire drill at noon" },
      link: "/announcements",
    };

    await sender.send(input);
    const scheduled = await sender.schedule({ ...input, settleKey: `announcement:${randomUUID()}`, sendAt: due() });
    createdScheduleIds.push(scheduled.id);
    await deliverDueScheduledNotifications(catalog, { transport });

    const payloads = sent.filter((s) => s.subscription.endpoint === endpoint).map((s) => s.payload);
    expect(payloads).toEqual([
      { title: "New announcement", body: "Open your inbox to read it.", link: "/announcements", unreadCount: 1 },
      { title: "New announcement", body: "Open your inbox to read it.", link: "/announcements", unreadCount: 2 },
    ]);
  });

  it("keeps the inbox row and skips push, with a warning, for a kind the catalog doesn't know", async () => {
    const { staff, client, endpoint } = await subscribedStaff();
    const { transport, sent } = stubTransport();
    const scheduled = await createNotificationSender(testManifest).schedule({
      kind: PING.id,
      audience: { type: "user", userId: staff.id },
      link: "/home",
      settleKey: `ping:${randomUUID()}`,
      sendAt: due(),
    });
    createdScheduleIds.push(scheduled.id);
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      await deliverDueScheduledNotifications(catalog, { transport });

      expect(warnings).toHaveBeenCalledWith(expect.stringMatching(/^\[notifications\].*sender_test:ping/));
    } finally {
      warnings.mockRestore();
    }
    expect((await listInbox(client)).items.some((n) => n.module === "sender_test" && n.kind === "ping")).toBe(true);
    expect(sent.filter((s) => s.subscription.endpoint === endpoint)).toEqual([]);
  });
});

/** A client that fails the test if anything on it is touched. */
function untouchableClient(): Supabase {
  return new Proxy({} as Supabase, {
    get(_target, prop) {
      throw new Error(`database touched (${String(prop)})`);
    },
  });
}
