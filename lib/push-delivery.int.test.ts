// Integration tests for Web Push delivery against local Postgres and real locale files,
// injecting only the narrow `PushTransport` boundary seam.
import { describe, expect, it, vi } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import {
  hasPushSubscription,
  listInbox,
  sendNotification,
  setNotificationPreference,
  upsertPushSubscription,
  type PushKindMeta,
  type PushPayload,
  type PushSendOutcome,
  type PushSubscriptionTarget,
  type PushTransport,
} from "@/lib/notifications-server";

const fx = setupFixtures();

const WAITING_KIND_META: PushKindMeta = {
  pushEnabled: true,
  pushTitle: "schedules.notifications.uniPlanWaiting.pushTitle",
  pushBody: "schedules.notifications.uniPlanWaiting.pushBody",
};

const OPT_IN_KIND_META: PushKindMeta = {
  pushEnabled: false,
  pushTitle: "schedules.notifications.uniPlanConfirmed.pushTitle",
  pushBody: "schedules.notifications.uniPlanConfirmed.pushBody",
};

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
    await upsertPushSubscription(staffClient, {
      endpoint: unknownEndpoint,
      p256dh: "k-xx",
      auth: "a-xx",
      locale: "xx-INVALID",
    });

    const { transport, sent } = createStubTransport();

    await sendNotification(
      {
        module: "schedules",
        kind: "uni_plan_submission_waiting",
        kindMeta: WAITING_KIND_META,
        audience: { type: "user", userId: staff.id },
        params: { firstName: "Ada", lastName: "Lovelace", secretReason: "Personal details" },
        link: "/submissions/77",
      },
      { supabase: fx.db, transport },
    );

    expect(sent).toHaveLength(4);
    const byEndpoint = new Map(sent.map((entry) => [entry.subscription.endpoint, entry.payload]));

    expect(byEndpoint.get(enEndpoint)).toEqual({
      title: "Uni plan submission waiting",
      body: "A student sent a new uni plan for review.",
      link: "/submissions/77",
    });
    expect(byEndpoint.get(deEndpoint)).toEqual({
      title: "Uni-Plan-Einreichung offen",
      body: "Ein neuer Uni-Plan wartet auf Prüfung.",
      link: "/submissions/77",
    });
    expect(byEndpoint.get(trEndpoint)).toEqual({
      title: "Üniversite planı gönderimi bekliyor",
      body: "Bir öğrenci inceleme için yeni üniversite planı gönderdi.",
      link: "/submissions/77",
    });
    // Unknown locale falls back cleanly to the app's defaultLocale ("tr" in locales/config.json).
    expect(byEndpoint.get(unknownEndpoint)).toEqual({
      title: "Üniversite planı gönderimi bekliyor",
      body: "Bir öğrenci inceleme için yeni üniversite planı gönderdi.",
      link: "/submissions/77",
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
    await setNotificationPreference(optedOutClient, optedOutStaff.id, {
      module: "schedules",
      kind: "uni_plan_submission_waiting",
      pushEnabled: false,
    });

    const { transport: t1, sent: sent1 } = createStubTransport();
    await sendNotification(
      {
        module: "schedules",
        kind: "uni_plan_submission_waiting",
        kindMeta: WAITING_KIND_META,
        audience: { type: "user", userId: optedOutStaff.id },
        link: "/submissions/1",
      },
      { supabase: fx.db, transport: t1 },
    );
    await sendNotification(
      {
        module: "schedules",
        kind: "uni_plan_submission_waiting",
        kindMeta: WAITING_KIND_META,
        audience: { type: "user", userId: defaultOnStaff.id },
        link: "/submissions/1",
      },
      { supabase: fx.db, transport: t1 },
    );

    // Only default-on staff received a push; opted-out staff still received the inbox row.
    expect(sent1.map((s) => s.subscription.endpoint)).toEqual([defaultOnEndpoint]);
    expect((await listInbox(optedOutClient, { filter: "unread" })).items).toHaveLength(1);
    expect((await listInbox(defaultOnClient, { filter: "unread" })).items).toHaveLength(1);

    // Manifest default false skips push unless explicitly enabled by override.
    await setNotificationPreference(optedOutClient, optedOutStaff.id, {
      module: "schedules",
      kind: "opt_in_kind",
      pushEnabled: true,
    });

    const { transport: t2, sent: sent2 } = createStubTransport();
    await sendNotification(
      {
        module: "schedules",
        kind: "opt_in_kind",
        kindMeta: OPT_IN_KIND_META,
        audience: { type: "user", userId: optedOutStaff.id },
        link: "/me/week/uni-plan",
      },
      { supabase: fx.db, transport: t2 },
    );
    await sendNotification(
      {
        module: "schedules",
        kind: "opt_in_kind",
        kindMeta: OPT_IN_KIND_META,
        audience: { type: "user", userId: defaultOnStaff.id },
        link: "/me/week/uni-plan",
      },
      { supabase: fx.db, transport: t2 },
    );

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

    await sendNotification(
      {
        module: "schedules",
        kind: "uni_plan_submission_waiting",
        kindMeta: WAITING_KIND_META,
        audience: { type: "user", userId: staff.id },
        link: "/submissions/88",
      },
      { supabase: fx.db, transport },
    );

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

      const rows = await sendNotification(
        {
          module: "schedules",
          kind: "uni_plan_submission_waiting",
          kindMeta: WAITING_KIND_META,
          audience: { type: "all_staff" },
          link: "/submissions/99",
        },
        { supabase: fx.db, transport },
      );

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

  it("no-ops cleanly when VAPID keys are unset at runtime while still creating inbox rows", async () => {
    const prev = {
      pub: process.env.VAPID_PUBLIC_KEY,
      priv: process.env.VAPID_PRIVATE_KEY,
      sub: process.env.VAPID_SUBJECT,
    };
    try {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      delete process.env.VAPID_SUBJECT;

      const staff = await fx.staff();
      const staffClient = await signIn(staff);
      await upsertPushSubscription(staffClient, {
        endpoint: uniqueEndpoint("noop-vapid"),
        p256dh: "k",
        auth: "a",
        locale: "en",
      });

      const rows = await sendNotification(
        {
          module: "schedules",
          kind: "uni_plan_submission_waiting",
          kindMeta: WAITING_KIND_META,
          audience: { type: "user", userId: staff.id },
          link: "/submissions/100",
        },
        { supabase: fx.db },
      );

      expect(rows).toHaveLength(1);
      expect((await listInbox(staffClient, { filter: "unread" })).items).toHaveLength(1);
    } finally {
      if (prev.pub === undefined) delete process.env.VAPID_PUBLIC_KEY;
      else process.env.VAPID_PUBLIC_KEY = prev.pub;
      if (prev.priv === undefined) delete process.env.VAPID_PRIVATE_KEY;
      else process.env.VAPID_PRIVATE_KEY = prev.priv;
      if (prev.sub === undefined) delete process.env.VAPID_SUBJECT;
      else process.env.VAPID_SUBJECT = prev.sub;
    }
  });

  it("schedules push via the injected async scheduler without blocking sendNotification", async () => {
    const staff = await fx.staff();
    const staffClient = await signIn(staff);
    const endpoint = uniqueEndpoint("async-after");

    await upsertPushSubscription(staffClient, { endpoint, p256dh: "k", auth: "a", locale: "en" });

    const { transport, sent } = createStubTransport();
    const pendingCallbacks: Array<() => Promise<void>> = [];

    const rows = await sendNotification(
      {
        module: "schedules",
        kind: "uni_plan_submission_waiting",
        kindMeta: WAITING_KIND_META,
        audience: { type: "user", userId: staff.id },
        link: "/submissions/101",
      },
      {
        supabase: fx.db,
        transport,
        schedule: (cb) => {
          pendingCallbacks.push(cb);
        },
      },
    );

    // Inbox row is already saved and sendNotification returned before push ran.
    expect(rows).toHaveLength(1);
    expect(sent).toHaveLength(0);
    expect(pendingCallbacks).toHaveLength(1);

    // Running the scheduled `after()` callback delivers the push.
    await pendingCallbacks[0]();
    expect(sent).toHaveLength(1);
    expect(sent[0].subscription.endpoint).toBe(endpoint);
  });
});
