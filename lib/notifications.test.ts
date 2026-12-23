import { describe, expect, it } from "vitest";
import en from "@/locales/en/messages.json";
import de from "@/locales/de/messages.json";
import { createI18n } from "@/lib/i18n/core";
import { localeSettings } from "@/lib/i18n/config";
import {
  ANNOUNCEMENT_POSTED_KIND,
  UNREAD_REFRESH_MIN_INTERVAL_MS,
  buildNotificationSettingsGroups,
  coreNotifications,
  formatUnreadBadge,
  notificationCatalog,
  shouldRefreshUnread,
  type NotificationSource,
} from "@/lib/notifications";

const i18nEn = createI18n(localeSettings("en"), en);
const i18nDe = createI18n(localeSettings("de"), de);

const coreSource: NotificationSource = {
  id: "core",
  label: "inbox.coreModule",
  notifications: [],
  renderers: {},
};

const sampleModule: NotificationSource = {
  id: "schedules",
  label: "nav.schedules",
  notifications: [
    {
      id: "waiting",
      shell: "staff",
      label: "nav.pendingSubmission",
      description: "nav.uniPlan",
      pushEnabled: true,
      pushTitle: "nav.pendingSubmission",
      pushBody: "nav.schedules",
    },
    {
      id: "confirmed",
      shell: "student",
      label: "nav.uniPlan",
      description: "nav.myWeek",
      pushEnabled: false,
      pushTitle: "nav.uniPlan",
      pushBody: "nav.myWeek",
    },
  ],
  renderers: {
    waiting: (params, { t }) => ({
      title: t("common.fullName", {
        first: String(params.firstName ?? ""),
        last: String(params.lastName ?? ""),
      }),
      body: t("nav.pendingSubmission"),
    }),
    confirmed: (_params, { t }) => ({
      title: t("nav.uniPlan"),
    }),
  },
};

describe("notificationCatalog", () => {
  it("composes Core and Module kinds in registry order and filters by shell", () => {
    const catalog = notificationCatalog(coreSource, [sampleModule]);

    expect(catalog.all.map((k) => `${k.module}:${k.id}`)).toEqual(["schedules:waiting", "schedules:confirmed"]);
    expect(catalog.forShell("staff").map((k) => k.id)).toEqual(["waiting"]);
    expect(catalog.forShell("student").map((k) => k.id)).toEqual(["confirmed"]);
    expect(catalog.byModule("staff")).toEqual([
      {
        id: "schedules",
        label: "nav.schedules",
        kinds: [expect.objectContaining({ id: "waiting", shell: "staff", pushEnabled: true })],
      },
    ]);
    expect(catalog.byModule("student")).toEqual([
      {
        id: "schedules",
        label: "nav.schedules",
        kinds: [expect.objectContaining({ id: "confirmed", shell: "student", pushEnabled: false })],
      },
    ]);
  });

  it("looks up kinds by (module, kind) and returns undefined for unknown ones", () => {
    const catalog = notificationCatalog(coreSource, [sampleModule]);
    expect(catalog.get("schedules", "waiting")?.pushEnabled).toBe(true);
    expect(catalog.get("schedules", "unknown")).toBeUndefined();
    expect(catalog.get("other", "waiting")).toBeUndefined();
  });

  it("formats inbox copy and falls back gracefully for unknown kinds", () => {
    const catalog = notificationCatalog(coreSource, [sampleModule]);

    expect(
      catalog.formatInbox(
        { module: "schedules", kind: "waiting", params: { firstName: "Ada", lastName: "Lovelace" } },
        i18nEn,
      ),
    ).toEqual({
      title: "Ada Lovelace",
      body: en.nav.pendingSubmission,
    });

    expect(catalog.formatInbox({ module: "unknown", kind: "nope", params: {} }, i18nEn)).toEqual({
      title: en.inbox.unknownNotification,
    });
    expect(catalog.formatInbox({ module: "unknown", kind: "nope", params: null }, i18nEn)).toEqual({
      title: en.inbox.unknownNotification,
    });
  });

  it("formats personal-data-free push copy from manifest keys and returns null for unknown kinds", () => {
    const catalog = notificationCatalog(coreSource, [sampleModule]);

    expect(catalog.formatPush("schedules", "waiting", i18nEn)).toEqual({
      title: en.nav.pendingSubmission,
      body: en.nav.schedules,
    });
    expect(catalog.formatPush("schedules", "missing", i18nEn)).toBeNull();
  });

  it("fails loudly on duplicate kind ids, missing renderers, or undeclared renderers", () => {
    expect(() =>
      notificationCatalog(coreSource, [
        {
          ...sampleModule,
          notifications: [sampleModule.notifications[0], sampleModule.notifications[0]],
        },
      ]),
    ).toThrow(/duplicate/i);

    expect(() =>
      notificationCatalog(coreSource, [
        {
          ...sampleModule,
          renderers: { waiting: sampleModule.renderers.waiting },
        },
      ]),
    ).toThrow(/renderer/i);

    expect(() =>
      notificationCatalog(coreSource, [
        {
          ...sampleModule,
          renderers: {
            ...sampleModule.renderers,
            extra: () => ({ title: "x" }),
          },
        },
      ]),
    ).toThrow(/undeclared/i);
  });

  it("includes multi-shell kinds in both shells and groups Core's announcement_posted under General", () => {
    const catalog = notificationCatalog(coreNotifications, [sampleModule]);

    expect(catalog.get("core", ANNOUNCEMENT_POSTED_KIND.id)).toMatchObject({
      module: "core",
      id: "announcement_posted",
      pushEnabled: true,
    });

    expect(catalog.forShell("staff").map((k) => `${k.module}:${k.id}`)).toEqual([
      "core:announcement_posted",
      "core:user_waiting",
      "schedules:waiting",
    ]);
    expect(catalog.forShell("student").map((k) => `${k.module}:${k.id}`)).toEqual([
      "core:announcement_posted",
      "schedules:confirmed",
    ]);

    expect(catalog.byModule("staff", { facilityAdmin: true })[0]).toMatchObject({
      id: "core",
      label: "inbox.coreModule",
      kinds: [
        expect.objectContaining({ id: "announcement_posted", pushEnabled: true }),
        expect.objectContaining({ id: "user_waiting", pushEnabled: true }),
      ],
    });

    // Inbox copy shows Announcement title and Group/Club audience in the viewer's language.
    expect(
      catalog.formatInbox(
        { module: "core", kind: "announcement_posted", params: { title: "Quiet hours" } },
        i18nEn,
      ),
    ).toEqual({
      title: "New announcement",
      body: "Quiet hours",
    });

    expect(
      catalog.formatInbox(
        {
          module: "core",
          kind: "announcement_posted",
          params: { title: "Floor meeting", groupName: "Alpha", groupKind: "group" },
        },
        i18nEn,
      ),
    ).toEqual({
      title: "New announcement · Group: Alpha",
      body: "Floor meeting",
    });

    expect(
      catalog.formatInbox(
        {
          module: "core",
          kind: "announcement_posted",
          params: { title: "Build night", groupName: "Robotics", groupKind: "club" },
        },
        i18nDe,
      ),
    ).toEqual({
      title: "Neue Ankündigung · Club: Robotics",
      body: "Build night",
    });

    // Push copy is personal-data-free.
    expect(catalog.formatPush("core", "announcement_posted", i18nEn)).toEqual({
      title: "New announcement",
      body: "Open your inbox to read it.",
    });
  });

  it("tells staff that a User waits for approval, naming them in the inbox but not in the push", () => {
    const catalog = notificationCatalog(coreNotifications, []);
    const inbox = (params: Record<string, unknown>) =>
      catalog.formatInbox({ module: "core", kind: "user_waiting", params }, i18nEn);

    expect({
      staff: catalog.forShell("staff").some((k) => k.id === "user_waiting"),
      student: catalog.forShell("student").some((k) => k.id === "user_waiting"),
    }).toEqual({ staff: true, student: false });
    expect({
      named: inbox({ name: "Ayşe Kaya", email: "ayse@example.com" }),
      unnamed: inbox({ name: " ", email: "ayse@example.com" }),
      empty: inbox({}),
      push: catalog.formatPush("core", "user_waiting", i18nEn),
    }).toEqual({
      named: { title: "User waiting for approval", body: "Ayşe Kaya is waiting for your approval." },
      unnamed: { title: "User waiting for approval", body: "ayse@example.com is waiting for your approval." },
      empty: {
        title: "User waiting for approval",
        body: "Someone is waiting for your approval. Open the Users page.",
      },
      push: { title: "User waiting for approval", body: "Someone is waiting for your approval. Open the Users page." },
    });
  });
});

describe("buildNotificationSettingsGroups", () => {
  const secondModule: NotificationSource = {
    id: "attendance",
    label: "attendance.name",
    notifications: [
      {
        id: "roll_call_open",
        shell: "staff",
        label: "attendance.name",
        description: "attendance.name",
        pushEnabled: false,
        pushTitle: "attendance.name",
        pushBody: "attendance.name",
      },
    ],
    renderers: {
      roll_call_open: (_params, { t }) => ({ title: t("attendance.name") }),
    },
  };

  it("groups role-filtered kinds by module in registry order and omits modules with no kinds for that shell", () => {
    const catalog = notificationCatalog(coreSource, [sampleModule, secondModule]);

    const staffGroups = buildNotificationSettingsGroups(
      catalog,
      "staff",
      [{ module: "schedules", kind: "waiting", push_enabled: false }],
      i18nEn,
    );
    expect(staffGroups).toEqual([
      {
        id: "schedules",
        label: en.nav.schedules,
        kinds: [
          {
            module: "schedules",
            kind: "waiting",
            label: en.nav.pendingSubmission,
            description: en.nav.uniPlan,
            pushEnabled: false,
            defaultPushEnabled: true,
          },
        ],
      },
      {
        id: "attendance",
        label: en.attendance.name,
        kinds: [
          {
            module: "attendance",
            kind: "roll_call_open",
            label: en.attendance.name,
            description: en.attendance.name,
            pushEnabled: false,
            defaultPushEnabled: false,
          },
        ],
      },
    ]);

    // Student shell omits attendance (staff-only) and shows only student kinds with manifest default.
    const studentGroups = buildNotificationSettingsGroups(catalog, "student", [], i18nDe);
    expect(studentGroups).toEqual([
      {
        id: "schedules",
        label: de.nav.schedules,
        kinds: [
          {
            module: "schedules",
            kind: "confirmed",
            label: de.nav.uniPlan,
            description: de.nav.myWeek,
            pushEnabled: false,
            defaultPushEnabled: false,
          },
        ],
      },
    ]);
  });

  it("lists for a Guest only the Guest kinds of the Modules they have access to", () => {
    const guestSource = (id: string): NotificationSource => ({
      ...sampleModule,
      id,
      notifications: [...sampleModule.notifications, { ...sampleModule.notifications[1], id: "ready", shell: "guest" }],
      renderers: { ...sampleModule.renderers, ready: () => ({ title: "ready" }) },
    });
    const catalog = notificationCatalog(coreNotifications, [guestSource("laundry"), guestSource("rooms")]);
    const kinds = (moduleAccess?: readonly string[]) =>
      buildNotificationSettingsGroups(catalog, "guest", [], i18nEn, { moduleAccess }).map((g) => [g.id, g.kinds.map((k) => k.kind)]);

    expect(kinds(["rooms"])).toEqual([["rooms", ["ready"]]]);
    expect(kinds(["rooms", "laundry"])).toEqual([["laundry", ["ready"]], ["rooms", ["ready"]]]);
    expect(kinds()).toEqual([]);
  });

  it.each([
    [false, []],
    [true, ["user_waiting"]],
  ])("lists the Core's admin-only kinds only for Facility admins (admin: %s)", (facilityAdmin, expected) => {
    const catalog = notificationCatalog(coreNotifications, []);
    const kinds = buildNotificationSettingsGroups(catalog, "staff", [], i18nEn, { facilityAdmin })
      .flatMap((g) => g.kinds.map((k) => k.kind))
      .filter((k) => k === "user_waiting");
    expect(kinds).toEqual(expected);
  });
});

describe("formatUnreadBadge", () => {
  it("hides the badge at zero or negative counts, shows exact numbers up to 99, and caps at 99+", () => {
    expect(formatUnreadBadge(-3)).toBeNull();
    expect(formatUnreadBadge(0)).toBeNull();
    expect(formatUnreadBadge(1)).toBe("1");
    expect(formatUnreadBadge(99)).toBe("99");
    expect(formatUnreadBadge(100)).toBe("99+");
  });
});

describe("shouldRefreshUnread", () => {
  it("throttles focus refreshes until the minimum interval has elapsed", () => {
    const start = 1_000_000;
    expect(shouldRefreshUnread(start, start)).toBe(false);
    expect(shouldRefreshUnread(start, start + UNREAD_REFRESH_MIN_INTERVAL_MS - 1)).toBe(false);
    expect(shouldRefreshUnread(start, start + UNREAD_REFRESH_MIN_INTERVAL_MS)).toBe(true);
  });
});
