import { describe, expect, it } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { coreNotifications, notificationCatalog, type NotificationSource } from "@/lib/notifications";
import {
  deletePushSubscription,
  getVapidPublicKey,
  hasPushSubscription,
  listNotificationPreferences,
  setNotificationPreference,
  syncPushSubscriptionLocale,
  upsertPushSubscription,
} from "@/lib/notifications-server";

const fx = setupFixtures();

const testModule: NotificationSource = {
  id: "schedules",
  label: "nav.schedules",
  notifications: [
    {
      id: "uni_plan_submission_waiting",
      shell: "staff",
      label: "nav.pendingSubmission",
      description: "nav.uniPlan",
      pushEnabled: true,
      pushTitle: "nav.pendingSubmission",
      pushBody: "nav.schedules",
    },
    {
      id: "uni_plan_submission_confirmed",
      shell: "student",
      label: "nav.uniPlan",
      description: "nav.myWeek",
      pushEnabled: false,
      pushTitle: "nav.uniPlan",
      pushBody: "nav.myWeek",
    },
  ],
  renderers: {
    uni_plan_submission_waiting: () => ({ title: "waiting" }),
    uni_plan_submission_confirmed: () => ({ title: "confirmed" }),
  },
};

const testCatalog = notificationCatalog(coreNotifications, [testModule]);

describe("Notification preferences and Web Push subscriptions", () => {
  it("persists per-kind preference overrides per user, validates kind/shell, and blocks waiting-room users", async () => {
    const staff = await fx.staff();
    const student = await fx.student({ firstName: "Ada" });
    const studentUser = await fx.studentAccount(student.id);
    const pending = await fx.pendingUser();

    const staffClient = await signIn(staff);
    const studentClient = await signIn(studentUser);
    const pendingClient = await signIn(pending);

    // Starts empty (manifest defaults apply).
    expect(await listNotificationPreferences(staffClient)).toEqual([]);

    // Staff toggles a kind off, then back on.
    const off = await setNotificationPreference(
      staffClient,
      staff.id,
      {
        module: "schedules",
        kind: "uni_plan_submission_waiting",
        pushEnabled: false,
      },
      { catalog: testCatalog, shell: "staff" },
    );
    expect(off.push_enabled).toBe(false);
    expect(await listNotificationPreferences(staffClient)).toEqual([
      {
        user_id: staff.id,
        module: "schedules",
        kind: "uni_plan_submission_waiting",
        push_enabled: false,
      },
    ]);

    const on = await setNotificationPreference(
      staffClient,
      staff.id,
      {
        module: "schedules",
        kind: "uni_plan_submission_waiting",
        pushEnabled: true,
      },
      { catalog: testCatalog, shell: "staff" },
    );
    expect(on.push_enabled).toBe(true);

    // Rejects unknown kind and cross-shell kind without persisting rows.
    await expect(
      setNotificationPreference(
        staffClient,
        staff.id,
        { module: "schedules", kind: "unknown_kind", pushEnabled: false },
        { catalog: testCatalog, shell: "staff" },
      ),
    ).rejects.toMatchObject({ key: "errors.generic" } satisfies Partial<UserError>);

    await expect(
      setNotificationPreference(
        staffClient,
        staff.id,
        { module: "schedules", kind: "uni_plan_submission_confirmed", pushEnabled: false },
        { catalog: testCatalog, shell: "staff" },
      ),
    ).rejects.toMatchObject({ key: "errors.generic" } satisfies Partial<UserError>);

    expect(await listNotificationPreferences(staffClient)).toHaveLength(1);

    // Student cannot see staff's preferences, cannot toggle staff-only kind, and can save their own
    // plus multi-shell Core kinds.
    expect(await listNotificationPreferences(studentClient)).toEqual([]);

    await expect(
      setNotificationPreference(
        studentClient,
        studentUser.id,
        { module: "schedules", kind: "uni_plan_submission_waiting", pushEnabled: false },
        { catalog: testCatalog, shell: "student" },
      ),
    ).rejects.toMatchObject({ key: "errors.generic" } satisfies Partial<UserError>);

    await setNotificationPreference(
      studentClient,
      studentUser.id,
      {
        module: "schedules",
        kind: "uni_plan_submission_confirmed",
        pushEnabled: false,
      },
      { catalog: testCatalog, shell: "student" },
    );
    await setNotificationPreference(
      studentClient,
      studentUser.id,
      {
        module: "core",
        kind: "announcement_posted",
        pushEnabled: false,
      },
      { catalog: testCatalog, shell: "student" },
    );
    expect(await listNotificationPreferences(studentClient)).toHaveLength(2);

    // Pending user is blocked by RLS.
    await expect(
      setNotificationPreference(
        pendingClient,
        pending.id,
        {
          module: "schedules",
          kind: "uni_plan_submission_waiting",
          pushEnabled: false,
        },
        { catalog: testCatalog, shell: "staff" },
      ),
    ).rejects.toThrow();
  });

  it("validates and normalizes subscription inputs and short-circuits blank endpoints", async () => {
    const staff = await fx.staff();
    const staffClient = await signIn(staff);

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const endpoint = `https://push.example/trim-${suffix}`;

    // Rejects blank fields and invalid locales.
    for (const invalid of [
      { endpoint: "   ", p256dh: "k", auth: "a", locale: "en" },
      { endpoint, p256dh: " ", auth: "a", locale: "en" },
      { endpoint, p256dh: "k", auth: "", locale: "en" },
      { endpoint, p256dh: "k", auth: "a", locale: "fr" },
    ]) {
      await expect(upsertPushSubscription(staffClient, invalid)).rejects.toMatchObject({
        key: "errors.generic",
      } satisfies Partial<UserError>);
    }

    // Trims surrounding whitespace on upsert, lookup, locale sync, and delete.
    const saved = await upsertPushSubscription(staffClient, {
      endpoint: `  ${endpoint}  `,
      p256dh: "  key-1  ",
      auth: "  auth-1  ",
      locale: "en",
    });
    expect(saved.endpoint).toBe(endpoint);
    expect(saved.p256dh).toBe("key-1");
    expect(saved.auth).toBe("auth-1");

    expect(await hasPushSubscription(staffClient, "   ")).toBe(false);
    expect(await hasPushSubscription(staffClient, ` ${endpoint} `)).toBe(true);

    expect(await syncPushSubscriptionLocale(staffClient, "   ", "de")).toBe(false);
    expect(await syncPushSubscriptionLocale(staffClient, endpoint, "xx")).toBe(false);
    expect(await syncPushSubscriptionLocale(staffClient, ` ${endpoint} `, "de")).toBe(true);

    await deletePushSubscription(staffClient, "   ");
    expect(await hasPushSubscription(staffClient, endpoint)).toBe(true);

    await deletePushSubscription(staffClient, ` ${endpoint} `);
    expect(await hasPushSubscription(staffClient, endpoint)).toBe(false);
  });

  it("handles subscription upsert, shared-device endpoint transfer, locale sync, and per-device deletion", async () => {
    const staff = await fx.staff();
    const student = await fx.student({ firstName: "Grace" });
    const studentUser = await fx.studentAccount(student.id);

    const staffClient = await signIn(staff);
    const studentClient = await signIn(studentUser);

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const phoneEndpoint = `https://push.example/phone-${suffix}`;
    const laptopEndpoint = `https://push.example/laptop-${suffix}`;

    // Staff subscribes on two devices.
    const phone = await upsertPushSubscription(staffClient, {
      endpoint: phoneEndpoint,
      p256dh: "p256dh-phone",
      auth: "auth-phone",
      locale: "en",
    });
    expect(phone.user_id).toBe(staff.id);
    expect(phone.locale).toBe("en");

    await upsertPushSubscription(staffClient, {
      endpoint: laptopEndpoint,
      p256dh: "p256dh-laptop",
      auth: "auth-laptop",
      locale: "en",
    });

    expect(await hasPushSubscription(staffClient, phoneEndpoint)).toBe(true);
    expect(await hasPushSubscription(staffClient, laptopEndpoint)).toBe(true);

    // Locale sync updates only when the locale differs.
    expect(await syncPushSubscriptionLocale(staffClient, phoneEndpoint, "en")).toBe(false);
    expect(await syncPushSubscriptionLocale(staffClient, phoneEndpoint, "tr")).toBe(true);
    expect(await syncPushSubscriptionLocale(staffClient, phoneEndpoint, "tr")).toBe(false);

    // Deleting one device leaves the other device's subscription untouched.
    await deletePushSubscription(staffClient, laptopEndpoint);
    expect(await hasPushSubscription(staffClient, laptopEndpoint)).toBe(false);
    expect(await hasPushSubscription(staffClient, phoneEndpoint)).toBe(true);

    // Shared device: student re-registers the same phone endpoint -> ownership transfers cleanly.
    const transferred = await upsertPushSubscription(studentClient, {
      endpoint: phoneEndpoint,
      p256dh: "p256dh-phone-2",
      auth: "auth-phone-2",
      locale: "de",
    });
    expect(transferred.user_id).toBe(studentUser.id);
    expect(transferred.locale).toBe("de");
    expect(await hasPushSubscription(staffClient, phoneEndpoint)).toBe(false);
    expect(await hasPushSubscription(studentClient, phoneEndpoint)).toBe(true);

    // Sign-out cleanup removes the current device's subscription row.
    await deletePushSubscription(studentClient, phoneEndpoint);
    expect(await hasPushSubscription(studentClient, phoneEndpoint)).toBe(false);
  });

  it("blocks pending and inactive-student accounts from subscribing and cleans up on access loss", async () => {
    const pending = await fx.pendingUser();
    const student = await fx.student({ firstName: "Alan" });
    const studentUser = await fx.studentAccount(student.id);

    const pendingClient = await signIn(pending);
    const studentClient = await signIn(studentUser);

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const endpoint = `https://push.example/access-loss-${suffix}`;

    await expect(
      upsertPushSubscription(pendingClient, {
        endpoint,
        p256dh: "k",
        auth: "a",
        locale: "en",
      }),
    ).rejects.toThrow();

    // Active student subscribes, then loses access via deactivation -> trigger removes row.
    await upsertPushSubscription(studentClient, {
      endpoint,
      p256dh: "k",
      auth: "a",
      locale: "en",
    });
    expect(await hasPushSubscription(studentClient, endpoint)).toBe(true);

    await fx.db.from("students").update({ is_active: false }).eq("id", student.id);
    const { count } = await fx.db
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("endpoint", endpoint);
    expect(count).toBe(0);

    // Inactive student cannot re-subscribe.
    await expect(
      upsertPushSubscription(studentClient, {
        endpoint,
        p256dh: "k2",
        auth: "a2",
        locale: "en",
      }),
    ).rejects.toThrow();
  });

  it("returns the VAPID public key only when all three VAPID env vars are set and non-blank", () => {
    const prev = {
      pub: process.env.VAPID_PUBLIC_KEY,
      priv: process.env.VAPID_PRIVATE_KEY,
      sub: process.env.VAPID_SUBJECT,
    };
    try {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      delete process.env.VAPID_SUBJECT;
      expect(getVapidPublicKey()).toBeNull();

      // Partial config (public key set without private key or subject) must report unavailable.
      process.env.VAPID_PUBLIC_KEY = "  BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U  ";
      expect(getVapidPublicKey()).toBeNull();

      process.env.VAPID_PRIVATE_KEY = "priv-key";
      process.env.VAPID_SUBJECT = "   ";
      expect(getVapidPublicKey()).toBeNull();

      process.env.VAPID_SUBJECT = "mailto:ops@example.org";
      expect(getVapidPublicKey()).toBe(
        "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
      );
    } finally {
      if (prev.pub === undefined) delete process.env.VAPID_PUBLIC_KEY;
      else process.env.VAPID_PUBLIC_KEY = prev.pub;
      if (prev.priv === undefined) delete process.env.VAPID_PRIVATE_KEY;
      else process.env.VAPID_PRIVATE_KEY = prev.priv;
      if (prev.sub === undefined) delete process.env.VAPID_SUBJECT;
      else process.env.VAPID_SUBJECT = prev.sub;
    }
  });
});
