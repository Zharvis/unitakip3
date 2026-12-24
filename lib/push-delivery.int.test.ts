// Integration tests for Web Push delivery against local Postgres and real locale files, sending
// through a Notification sender with only the narrow `PushTransport` boundary seam stubbed.
import { describe, expect, it, vi } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import type { NotificationKindMeta } from "@/lib/module-manifest";
import { coreNotifications, notificationCatalog } from "@/lib/notifications";
import { createNotificationSender } from "@/lib/notification-sender";
import {
  hasPushSubscription,
  listInbox,
  markNotificationRead,
  setNotificationPreference,
  upsertPushSubscription,
} from "@/lib/notifications-server";
import type {
  PushPayload,
  PushSendOutcome,
  PushSubscriptionTarget,
  PushTransport,
} from "@/lib/push-delivery";

const fx = setupFixtures();

/** Pushes by default. */
const WAITING: NotificationKindMeta = {
  id: "waiting",
  shell: "staff",
  label: "schedules.notifications.uniPlanWaiting.label",
  description: "schedules.notifications.uniPlanWaiting.description",
  pushEnabled: true,
  pushTitle: "schedules.notifications.uniPlanWaiting.pushTitle",
  pushBody: "schedules.notifications.uniPlanWaiting.pushBody",
};

/** Pushes only when the User opts in. */
const OPT_IN: NotificationKindMeta = {
  id: "opt_in",
  shell: "staff",
  label: "schedules.notifications.uniPlanConfirmed.label",
  description: "schedules.notifications.uniPlanConfirmed.description",
  pushEnabled: false,
  pushTitle: "schedules.notifications.uniPlanConfirmed.pushTitle",
  pushBody: "schedules.notifications.uniPlanConfirmed.pushBody",
};

const TEST_SOURCE = {
  id: "push_test",
  label: "nav.schedules" as const,
  notifications: [WAITING, OPT_IN],
  renderers: {
    waiting: () => ({ title: "waiting" }),
    opt_in: () => ({ title: "opt_in" }),
  },
};
const TEST_CATALOG = notificationCatalog(coreNotifications, [TEST_SOURCE]);

/** A sender bound to the test source; outside a request, push runs inline. */
const senderWith = (transport: PushTransport) => createNotificationSender(TEST_SOURCE, { transport });

type CapturedPush = {
  subscription: PushSubscriptionTarget;
  payload: PushPayload;
};

function createStubTransport(
  handler?: (sub: PushSubscriptionTarget, payload: PushPayload) => PushSendOutcome | Promise<PushSendOutcome>,
): { transport: PushTransport; sent: CapturedPush[] } {
  const sent: CapturedPush[] = [];
  const transport: PushTransport = {
    async sendPush(subscription, payload) {
      sent.push({ subscription, payload });
      return handler ? await handler(subscription, payload) : "ok";
    },
  };
  return { transport, sent };
}

function uniqueEndpoint(label: string): string {
  return `https://push.example/${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe("Web Push delivery engine (integration)", () => {
  it("renders per-device locale payloads across multiple devices with zero personal data", async () => {
    const staff = await fx.staff();
    const staffClient = await signIn(staff);

    const enEndpoint = uniqueEndpoint("en");
    const deEndpoint = uniqueEndpoint("de");
    const trEndpoint = uniqueEndpoint("tr");
    const unknownEndpoint = uniqueEndpoint("unknown");

    await upsertPushSubscription(staffClient, { endpoint: enEndpoint, p256dh: "k-en", auth: "a-en", locale: "en" });
    await upsertPushSubscription(staffClient, { endpoint: deEndpoint, p256dh: "k-de", auth: "a-de", locale: "de" });
    await upsertPushSubscription(staffClient, { endpoint: trEndpoint, p256dh: "k-tr", auth: "a-tr", locale: "tr" });
    // Seed a legacy/unrecognised locale directly in the DB (bypassing write validation) to verify
    // push delivery still falls back cleanly to defaultLocale.
    const { error: legacyErr } = await fx.db.from("push_subscriptions").insert({
      user_id: staff.id,
      endpoint: unknownEndpoint,
      p256dh: "k-xx",
      auth: "a-xx",
      locale: "xx-INVALID",
    });
    expect(legacyErr).toBeNull();

    const { transport, sent } = createStubTransport();

    await senderWith(transport).send({
      kind: WAITING.id,
      audience: { type: "user", userId: staff.id },
      params: { firstName: "Ada", lastName: "Lovelace", secretReason: "Personal details" },
      link: "/submissions/k9x2m8",
    });

    expect(sent).toHaveLength(4);
    const byEndpoint = new Map(sent.map((entry) => [entry.subscription.endpoint, entry.payload]));

    expect(byEndpoint.get(enEndpoint)).toEqual({
      title: "Uni plan submission waiting",
      body: "A student sent a new uni plan for review.",
      link: "/submissions/k9x2m8",
      unreadCount: 1,
    });
    expect(byEndpoint.get(deEndpoint)).toEqual({
      title: "Uni-Plan-Einreichung offen",
      body: "Ein neuer Uni-Plan wartet auf Prüfung.",
      link: "/submissions/k9x2m8",
      unreadCount: 1,
    });
    expect(byEndpoint.get(trEndpoint)).toEqual({
      title: "Üniversite planı gönderimi bekliyor",
      body: "Bir talebe inceleme için yeni üniversite planı gönderdi.",
      link: "/submissions/k9x2m8",
      unreadCount: 1,
    });
    // Unknown locale falls back cleanly to the app's defaultLocale ("tr" in locales/config.json).
    expect(byEndpoint.get(unknownEndpoint)).toEqual({
      title: "Üniversite planı gönderimi bekliyor",
      body: "Bir talebe inceleme için yeni üniversite planı gönderdi.",
      link: "/submissions/k9x2m8",
      unreadCount: 1,
    });

    // Assert zero personal data leaks into any captured payload.
    for (const { payload } of sent) {
      const serialized = JSON.stringify(payload);
      expect(serialized).not.toContain("Ada");
      expect(serialized).not.toContain("Lovelace");
      expect(serialized).not.toContain("Personal details");
    }
  });

  it("respects per-kind push preferences and manifest defaults while always creating inbox rows", async () => {
    const optedOutStaff = await fx.staff();
    const defaultOnStaff = await fx.staff();
    const optedOutClient = await signIn(optedOutStaff);
    const defaultOnClient = await signIn(defaultOnStaff);

    const optedOutEndpoint = uniqueEndpoint("opted-out");
    const defaultOnEndpoint = uniqueEndpoint("default-on");

    await upsertPushSubscription(optedOutClient, {
      endpoint: optedOutEndpoint,
      p256dh: "k1",
      auth: "a1",
      locale: "en",
    });
    await upsertPushSubscription(defaultOnClient, {
      endpoint: defaultOnEndpoint,
      p256dh: "k2",
      auth: "a2",
      locale: "en",
    });

    // Staff 1 opts out of a default-on kind.
    await setNotificationPreference(
      optedOutClient,
      optedOutStaff.id,
      {
        module: TEST_SOURCE.id,
        kind: WAITING.id,
        pushEnabled: false,
      },
      { catalog: TEST_CATALOG, shell: "staff" },
    );

    const { transport: t1, sent: sent1 } = createStubTransport();
    await senderWith(t1).send({
      kind: WAITING.id,
      audience: { type: "user", userId: optedOutStaff.id },
      link: "/submissions/m8n7p6",
    });
    await senderWith(t1).send({
      kind: WAITING.id,
      audience: { type: "user", userId: defaultOnStaff.id },
      link: "/submissions/m8n7p6",
    });

    // Only default-on staff received a push; opted-out staff still received the inbox row.
    expect(sent1.map((s) => s.subscription.endpoint)).toEqual([defaultOnEndpoint]);
    expect((await listInbox(optedOutClient, { filter: "unread" })).items).toHaveLength(1);
    expect((await listInbox(defaultOnClient, { filter: "unread" })).items).toHaveLength(1);

    // Manifest default false skips push unless explicitly enabled by override.
    await setNotificationPreference(
      optedOutClient,
      optedOutStaff.id,
      {
        module: TEST_SOURCE.id,
        kind: OPT_IN.id,
        pushEnabled: true,
      },
      { catalog: TEST_CATALOG, shell: "staff" },
    );

    const { transport: t2, sent: sent2 } = createStubTransport();
    await senderWith(t2).send({
      kind: OPT_IN.id,
      audience: { type: "user", userId: optedOutStaff.id },
      link: "/me/week/uni-plan",
    });
    await senderWith(t2).send({
      kind: OPT_IN.id,
      audience: { type: "user", userId: defaultOnStaff.id },
      link: "/me/week/uni-plan",
    });

    expect(sent2.map((s) => s.subscription.endpoint)).toEqual([optedOutEndpoint]);
  });

  it("deletes expired (404/410 -> gone) subscriptions immediately while keeping healthy devices", async () => {
    const staff = await fx.staff();
    const staffClient = await signIn(staff);

    const expiredEndpoint = uniqueEndpoint("expired");
    const healthyEndpoint = uniqueEndpoint("healthy");

    await upsertPushSubscription(staffClient, {
      endpoint: expiredEndpoint,
      p256dh: "k-exp",
      auth: "a-exp",
      locale: "en",
    });
    await upsertPushSubscription(staffClient, {
      endpoint: healthyEndpoint,
      p256dh: "k-ok",
      auth: "a-ok",
      locale: "de",
    });

    const { transport, sent } = createStubTransport((sub) =>
      sub.endpoint === expiredEndpoint ? "gone" : "ok",
    );

    await senderWith(transport).send({
      kind: WAITING.id,
      audience: { type: "user", userId: staff.id },
      link: "/submissions/p2q3r4",
    });

    expect(sent).toHaveLength(2);
    expect(await hasPushSubscription(staffClient, expiredEndpoint)).toBe(false);
    expect(await hasPushSubscription(staffClient, healthyEndpoint)).toBe(true);
  });

  it("logs transient errors and continues delivering to remaining devices and recipients without throwing", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const staff1 = await fx.staff();
      const staff2 = await fx.staff();
      const s1Client = await signIn(staff1);
      const s2Client = await signIn(staff2);

      const errorEndpoint = uniqueEndpoint("err-5xx");
      const throwingEndpoint = uniqueEndpoint("err-throw");
      const okEndpoint = uniqueEndpoint("ok-other-user");

      await upsertPushSubscription(s1Client, { endpoint: errorEndpoint, p256dh: "k1", auth: "a1", locale: "en" });
      await upsertPushSubscription(s1Client, { endpoint: throwingEndpoint, p256dh: "k2", auth: "a2", locale: "en" });
      await upsertPushSubscription(s2Client, { endpoint: okEndpoint, p256dh: "k3", auth: "a3", locale: "en" });

      const { transport, sent } = createStubTransport((sub) => {
        if (sub.endpoint === errorEndpoint) return "error";
        if (sub.endpoint === throwingEndpoint) throw new Error("Socket hang up");
        return "ok";
      });

      const rows = await senderWith(transport).send({
        kind: WAITING.id,
        audience: { type: "all_staff" },
        facilityId: await fx.ownFacilityId(),
        link: "/submissions/s5t6v7",
      });

      expect(rows.some((r) => r.user_id === staff1.id)).toBe(true);
      expect(rows.some((r) => r.user_id === staff2.id)).toBe(true);

      const attempted = new Set(sent.map((s) => s.subscription.endpoint));
      expect(attempted.has(errorEndpoint)).toBe(true);
      expect(attempted.has(throwingEndpoint)).toBe(true);
      expect(attempted.has(okEndpoint)).toBe(true);

      // Transient errors must NOT delete subscriptions.
      expect(await hasPushSubscription(s1Client, errorEndpoint)).toBe(true);
      expect(await hasPushSubscription(s1Client, throwingEndpoint)).toBe(true);
      expect(await hasPushSubscription(s2Client, okEndpoint)).toBe(true);
      expect(errSpy).toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
    }
  });

  it("includes each recipient's current unread count in PushPayload, excluding read and settled rows", async () => {
    const staff1 = await fx.staff();
    const staff2 = await fx.staff();
    const s1Client = await signIn(staff1);
    const s2Client = await signIn(staff2);

    const s1Phone = uniqueEndpoint("s1-phone");
    const s1Tablet = uniqueEndpoint("s1-tablet");
    const s2Phone = uniqueEndpoint("s2-phone");

    await upsertPushSubscription(s1Client, { endpoint: s1Phone, p256dh: "k1", auth: "a1", locale: "en" });
    await upsertPushSubscription(s1Client, { endpoint: s1Tablet, p256dh: "k2", auth: "a2", locale: "de" });
    await upsertPushSubscription(s2Client, { endpoint: s2Phone, p256dh: "k3", auth: "a3", locale: "en" });

    const { transport: setupTransport } = createStubTransport();
    const setupSender = senderWith(setupTransport);

    // 1. Read notification (should not count).
    const [readRow] = await setupSender.send({
      kind: WAITING.id,
      audience: { type: "user", userId: staff1.id },
      link: "/submissions/w8x9y0",
    });
    await markNotificationRead(s1Client, readRow.id);

    // 2. Settled notification (should not count).
    await setupSender.send({
      kind: WAITING.id,
      audience: { type: "user", userId: staff1.id },
      link: "/submissions/w8x9y1",
      settleKey: "badge-settled-102",
    });
    await setupSender.settle("badge-settled-102");

    // 3. Unread & unsettled notification for staff1 (counts as 1 before the next send).
    await setupSender.send({
      kind: WAITING.id,
      audience: { type: "user", userId: staff1.id },
      link: "/submissions/w8x9y2",
    });

    // 4. Broadcast to all staff: staff1 now has 2 unread, staff2 has 1 unread.
    const { transport, sent } = createStubTransport();
    await senderWith(transport).send({
      kind: WAITING.id,
      audience: { type: "all_staff" },
      facilityId: await fx.ownFacilityId(),
      link: "/submissions/w8x9y3",
    });

    const byEndpoint = new Map(sent.map((entry) => [entry.subscription.endpoint, entry.payload]));
    expect(byEndpoint.get(s1Phone)?.unreadCount).toBe(2);
    expect(byEndpoint.get(s1Tablet)?.unreadCount).toBe(2);
    expect(byEndpoint.get(s2Phone)?.unreadCount).toBe(1);
  });
});
