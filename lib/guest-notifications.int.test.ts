// What a Guest hears about (ADR 0021): Notifications from the Modules they have access to and
// nothing else, in the inbox, as a push and when scheduled, until that access ends.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { setupFixtures, signIn, type TestUser, type UserClient } from "@/integration/fixtures";
import { allowGuestModule } from "@/integration/guest-modules";
import { createAnnouncement, listAnnouncements } from "@/lib/announcements-server";
import type { NotificationKindMeta } from "@/lib/module-manifest";
import { createNotificationSender } from "@/lib/notification-sender";
import { coreNotifications, notificationCatalog, type NotificationSource } from "@/lib/notifications";
import { deliverDueScheduledNotifications } from "@/lib/notifications-cron";
import {
  hasPushSubscription,
  listInbox,
  listNotificationPreferences,
  markAllNotificationsRead,
  setNotificationPreference,
  syncPushSubscriptionLocale,
  unreadCount,
  unreadCountResponse,
  upsertPushSubscription,
  type NotificationAudience,
} from "@/lib/notifications-server";
import type { PushPayload, PushTransport } from "@/lib/push-delivery";
import * as users from "@/lib/users";

const SECOND_MODULE = "guest_test";
allowGuestModule(SECOND_MODULE);
const fx = setupFixtures();

const NOTE: NotificationKindMeta = {
  id: "note",
  shell: "guest",
  label: "inbox.title",
  description: "inbox.title",
  pushEnabled: true,
  pushTitle: "inbox.title",
  pushBody: "inbox.unknownNotification",
};
const source = (id: string): NotificationSource => ({
  id,
  label: "inbox.title",
  notifications: [NOTE],
  renderers: { note: () => ({ title: "note" }) },
});
const LAUNDRY = source("laundry");
const SECOND = source(SECOND_MODULE);
const catalog = notificationCatalog(coreNotifications, [LAUNDRY, SECOND]);

const pushed: { endpoint: string; payload: PushPayload }[] = [];
const transport: PushTransport = {
  async sendPush({ endpoint }, payload) {
    pushed.push({ endpoint, payload });
    return "ok";
  },
};
const senders = {
  laundry: createNotificationSender(LAUNDRY, { transport }),
  second: createNotificationSender(SECOND, { transport }),
  schedules: createNotificationSender(source("schedules"), { transport }),
  core: createNotificationSender(coreNotifications, { transport }),
};

let admin: UserClient;
let adminUser: TestUser;
beforeAll(async () => {
  adminUser = await fx.facilityAdmin();
  admin = await signIn(adminUser);
});

const LINK = "/guest/laundry";
const to = (user: TestUser): NotificationAudience => ({ type: "user", userId: user.id });
const note = (user: TestUser, link = LINK) => ({ kind: NOTE.id, audience: to(user), link });

/** Gives a Guest exactly `modules`, as a Facility admin does in the Users console. */
async function setModules(guest: TestUser, modules: string[]) {
  const change = { id: guest.id, role: "guest", studentId: null, modules };
  expect(await users.setRoles(admin, adminUser.id, [change], ["laundry", SECOND_MODULE])).toEqual({ done: [guest.id] });
}

async function subscribe(client: UserClient) {
  const endpoint = `https://push.example/guest-${randomUUID()}`;
  await upsertPushSubscription(client, { endpoint, p256dh: "k", auth: "a", locale: "en" });
  return endpoint;
}

const inboxModules = async (client: UserClient) => (await listInbox(client)).items.map((n) => n.module);
const pushesTo = (endpoint: string) => pushed.filter((p) => p.endpoint === endpoint).map((p) => p.payload);

describe("a Notification to one Guest", () => {
  it("arrives only from a Module they have access to, in an active Facility", async () => {
    const guest = await fx.guest();
    const client = await signIn(guest);
    const elsewhere = await fx.guest(["laundry"], (await fx.facility({ isActive: false })).id);

    expect((await senders.laundry.send(note(guest))).map((n) => n.user_id)).toEqual([guest.id]);
    expect(await senders.second.send(note(guest))).toEqual([]);
    expect(await senders.schedules.send(note(guest))).toEqual([]);
    expect(await senders.core.send({ ...note(guest), kind: "announcement_posted" })).toEqual([]);
    expect(await senders.laundry.send(note(await fx.guest([])))).toEqual([]);
    expect(await senders.laundry.send(note(elsewhere))).toEqual([]);

    expect(await inboxModules(client)).toEqual(["laundry"]);
    expect(await unreadCount(client)).toBe(1);
    expect(await (await unreadCountResponse(client)).json()).toEqual({ count: 1 });
    await markAllNotificationsRead(client);
    expect(await unreadCount(client)).toBe(0);
  });

  it("links to a Guest page, or isn't sent", async () => {
    const guest = await fx.guest();
    expect(await senders.laundry.send(note(guest, "/me/laundry"))).toEqual([]);
    expect(await senders.laundry.send(note(guest, "/guestbook"))).toEqual([]);
  });

  it("leaves behind what they were sent in an earlier role", async () => {
    const user = await fx.staff();
    await senders.core.send({ kind: "announcement_posted", audience: to(user), link: "/inbox" });
    await senders.laundry.send(note(user, "/laundry"));
    await setModules(user, ["laundry"]);
    const client = await signIn(user);

    expect(await inboxModules(client)).toEqual([]);
    expect(await unreadCount(client)).toBe(0);
    const endpoint = await subscribe(client);
    await senders.laundry.send(note(user));
    expect(pushesTo(endpoint).map((p) => p.unreadCount)).toEqual([1]);
  });
});

describe("shared audiences and Announcements", () => {
  it("never include a Guest, whichever Module sends", async () => {
    const facility = await fx.facility();
    const guest = await fx.guest(["laundry"], facility.id);
    const staff = await fx.staff(facility.id);
    const student = await fx.student({ facilityId: facility.id });
    const account = await fx.studentAccount(student.id);
    const group = await fx.group("Group", [student.id], facility.id);
    const club = await fx.club("Club", [student.id], facility.id);

    const recipients = async (audience: NotificationAudience) =>
      (await senders.laundry.send({ kind: NOTE.id, audience, link: LINK, facilityId: facility.id })).map((n) => n.user_id).toSorted();
    expect(await recipients({ type: "everyone" })).toEqual([staff.id, account.id].toSorted());
    expect(await recipients({ type: "all_staff" })).toEqual([staff.id]);
    expect(await recipients({ type: "all_students" })).toEqual([account.id]);
    expect(await recipients({ type: "group", groupId: group.id })).toEqual([account.id]);
    expect(await recipients({ type: "group", groupId: club.id })).toEqual([account.id]);
    expect(await recipients({ type: "facility_admins" })).toEqual([]);

    const posted = await createAnnouncement(await signIn(staff), { title: "All", body: "Internal", audienceType: "everyone", groupId: null, showUntil: null });
    const guestClient = await signIn(guest);
    expect((await listAnnouncements(await signIn(account))).map((a) => a.id)).toEqual([posted.id]);
    expect(await listAnnouncements(guestClient)).toEqual([]);
    expect(await inboxModules(guestClient)).toEqual([]);
  });
});

describe("push for a Guest", () => {
  it("can be turned on for a device and off per kind, only for Modules they have access to", async () => {
    const guest = await fx.guest();
    const client = await signIn(guest);
    const endpoint = await subscribe(client);
    expect(await syncPushSubscriptionLocale(client, endpoint, "tr")).toBe(true);
    const push = (module: string, pushEnabled: boolean) =>
      setNotificationPreference(client, guest.id, { module, kind: NOTE.id, pushEnabled }, { catalog, shell: "guest" });

    await senders.laundry.send(note(guest));
    expect(pushesTo(endpoint).map((p) => p.link)).toEqual([LINK]);
    await push("laundry", false);
    expect((await listNotificationPreferences(client)).map((p) => [p.module, p.push_enabled])).toEqual([["laundry", false]]);
    await senders.laundry.send(note(guest));
    expect(pushesTo(endpoint)).toHaveLength(1);
    expect(await unreadCount(client)).toBe(2);

    await expect(push(SECOND_MODULE, false)).rejects.toMatchObject({ key: "errors.forbidden" });
  });

  it("is refused without access, and a device is forgotten when the last Module is taken away", async () => {
    const guest = await fx.guest();
    const client = await signIn(guest);
    const endpoint = await subscribe(client);

    await setModules(guest, [SECOND_MODULE]);
    expect(await hasPushSubscription(client, endpoint)).toBe(true);
    await setModules(guest, []);
    await expect(subscribe(client)).rejects.toMatchObject({ key: "errors.forbidden" });
    await setModules(guest, ["laundry"]);
    expect(await hasPushSubscription(client, endpoint)).toBe(false);
  });
});

it("losing one of two Modules ends its Notifications at once, scheduled ones included, and keeps the other's", async () => {
  const guest = await fx.guest(["laundry", SECOND_MODULE]);
  const client = await signIn(guest);
  const endpoint = await subscribe(client);
  await senders.laundry.send(note(guest));
  await senders.second.send(note(guest));
  expect(await unreadCount(client)).toBe(2);
  expect(pushesTo(endpoint).map((p) => p.unreadCount)).toEqual([1, 2]);

  const due = { ...note(guest), sendAt: new Date(Date.now() - 1000) };
  await senders.laundry.schedule({ ...due, settleKey: `guest-${randomUUID()}` });
  await senders.second.schedule({ ...due, settleKey: `guest-${randomUUID()}` });
  await setModules(guest, [SECOND_MODULE]);
  expect(await inboxModules(client)).toEqual([SECOND_MODULE]);
  expect(await unreadCount(client)).toBe(1);

  await deliverDueScheduledNotifications(catalog, { supabase: fx.db, transport });
  expect(await senders.laundry.send(note(guest))).toEqual([]);
  expect(await inboxModules(client)).toEqual([SECOND_MODULE, SECOND_MODULE]);
  // The badge counts only what the inbox still shows.
  expect(pushesTo(endpoint).map((p) => p.unreadCount)).toEqual([1, 2, 2]);

  // Undo brings the Module's earlier Notifications back.
  await setModules(guest, ["laundry", SECOND_MODULE]);
  expect((await inboxModules(client)).toSorted()).toEqual([SECOND_MODULE, SECOND_MODULE, "laundry"]);
});
