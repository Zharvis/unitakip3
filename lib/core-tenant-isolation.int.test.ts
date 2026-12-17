// Cross-Facility Core isolation, system_admin denial, inactive-Facility blocking/cron skipping,
// same-Facility Student link enforcement, and User transfer privacy across the Core server DAL (#301).
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type TestUser, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import * as announcements from "@/lib/announcements-server";
import * as cycles from "@/lib/cycles-server";
import * as groups from "@/lib/groups";
import { createNotificationSender } from "@/lib/notification-sender";
import { ANNOUNCEMENT_POSTED_KIND, coreNotifications } from "@/lib/notifications";
import { deliverDueScheduledNotifications } from "@/lib/notifications-cron";
import * as notificationsServer from "@/lib/notifications-server";
import * as onboarding from "@/lib/onboarding";
import type { PushKindLookup, PushPayload, PushSubscriptionTarget, PushTransport } from "@/lib/push-delivery";
import { searchIndexResponse } from "@/lib/search-index-server";
import * as students from "@/lib/students";
import { localDayKey, nextDayKey } from "@/lib/time";
import * as users from "@/lib/users";

const fx = setupFixtures();

const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

let facA: { id: number; name: string };
let facB: { id: number; name: string };
let facInactive: { id: number; name: string };

let fadminAUser: TestUser;
let staffAUser: TestUser;
let pendingAUser: TestUser;
let fadminBUser: TestUser;
let staffBUser: TestUser;
let pendingBUser: TestUser;
let unassignedPendingUser: TestUser;

let fadminA: UserClient;
let staffA: UserClient;
let studentAClient: UserClient;
let fadminB: UserClient;
let staffB: UserClient;
let fadminInactive: UserClient;
let staffInactive: UserClient;
let studentInactive: UserClient;
let sysAdmin: UserClient;

let stuAId: number;
let stuAPublicId: string;
let stuBId: number;
let stuBPublicId: string;
let grpAId: number;
let grpAPublicId: string;
let clubAId: number;
let grpBId: number;
let clubBId: number;

beforeAll(async () => {
  [facA, facB, facInactive] = await Promise.all([
    fx.facility({ name: "Tenant A", isActive: true }),
    fx.facility({ name: "Tenant B", isActive: true }),
    fx.facility({ name: "Tenant Inactive", isActive: false }),
  ]);

  const [stuA, stuB, stuInact] = await Promise.all([
    fx.student({ firstName: "Ada", lastName: "TenantA", facilityId: facA.id }),
    fx.student({ firstName: "Grace", lastName: "TenantB", facilityId: facB.id }),
    fx.student({ firstName: "Alan", lastName: "Inactive", facilityId: facInactive.id }),
  ]);
  stuAId = stuA.id;
  stuAPublicId = stuA.public_id;
  stuBId = stuB.id;
  stuBPublicId = stuB.public_id;

  const [grpA, clubA, grpB, clubB] = await Promise.all([
    fx.group("House A", [stuA.id], facA.id),
    fx.club("Chess A", [stuA.id], facA.id),
    fx.group("House B", [stuB.id], facB.id),
    fx.club("Chess B", [stuB.id], facB.id),
  ]);
  grpAId = grpA.id;
  grpAPublicId = grpA.public_id;
  clubAId = clubA.id;
  grpBId = grpB.id;
  clubBId = clubB.id;

  const [stuAUser, stuInactUser, fadminInactUser, staffInactUser, sysAdminUser] = await Promise.all([
    fx.studentAccount(stuA.id, facA.id),
    fx.studentAccount(stuInact.id, facInactive.id),
    fx.facilityAdmin(facInactive.id),
    fx.staff(facInactive.id),
    fx.systemAdmin(),
  ]);

  [fadminAUser, staffAUser, pendingAUser, fadminBUser, staffBUser, pendingBUser, unassignedPendingUser] =
    await Promise.all([
      fx.facilityAdmin(facA.id),
      fx.staff(facA.id),
      fx.pendingUser(facA.id),
      fx.facilityAdmin(facB.id),
      fx.staff(facB.id),
      fx.pendingUser(facB.id),
      fx.unassignedPendingUser(),
    ]);

  [fadminA, staffA, studentAClient, fadminB, staffB, fadminInactive, staffInactive, studentInactive, sysAdmin] =
    await Promise.all([
      signIn(fadminAUser),
      signIn(staffAUser),
      signIn(stuAUser),
      signIn(fadminBUser),
      signIn(staffBUser),
      signIn(fadminInactUser),
      signIn(staffInactUser),
      signIn(stuInactUser),
      signIn(sysAdminUser),
    ]);
});

describe("Users console and Student-link isolation", () => {
  test("listForAdmin, countPending, suggestions, setRoles, setRollCallTaker, and removePendingFromFacility are scoped to caller Facility", async () => {
    // Matchable student in facB with same name as a pending user in facA must NOT generate a cross-Facility suggestion.
    const stuBMatch = await fx.student({ firstName: "Cross", lastName: "Match", facilityId: facB.id });
    const pendingMatch = await fx.pendingUser(facA.id);
    await fx.db
      .from("profiles")
      .update({ full_name: `${stuBMatch.first_name} ${stuBMatch.last_name}` })
      .eq("id", pendingMatch.id);

    const overviewA = await users.listForAdmin(fadminA);
    const profileIdsA = new Set(overviewA.profiles.map((p) => p.id));
    const unlinkedIdsA = new Set(overviewA.unlinkedStudents.map((s) => s.id));

    expect(profileIdsA.has(staffAUser.id)).toBe(true);
    expect(profileIdsA.has(pendingAUser.id)).toBe(true);
    expect(profileIdsA.has(staffBUser.id)).toBe(false);
    expect(profileIdsA.has(pendingBUser.id)).toBe(false);
    expect(profileIdsA.has(unassignedPendingUser.id)).toBe(false);
    expect(unlinkedIdsA.has(stuBMatch.id)).toBe(false);
    expect(overviewA.profiles.find((p) => p.id === pendingMatch.id)?.suggestedStudent).toBeNull();

    // countPending counts only Facility A's pending users.
    const countBefore = await users.countPending(fadminA);
    await fx.pendingUser(facB.id);
    expect(await users.countPending(fadminA)).toBe(countBefore);
    await fx.pendingUser(facA.id);
    expect(await users.countPending(fadminA)).toBe(countBefore + 1);

    // Facility A admin cannot assign roles, link students, grant taker, or delete pending in Facility B or unassigned.
    const crossUpdate = await users.setRoles(fadminA, fadminAUser.id, [
      { id: pendingBUser.id, role: "staff", studentId: null },
    ]);
    expect(crossUpdate.done).toEqual([]);
    expect(crossUpdate.error).toEqual(failsWith("errors.invalidSelection"));

    // Cross-Facility student link (Facility A pending user -> Facility B Student) is rejected by DB trigger.
    const crossLink = await users.setRoles(fadminA, fadminAUser.id, [
      { id: pendingAUser.id, role: "student", studentId: stuBId },
    ]);
    expect(crossLink.done).toEqual([]);
    expect(crossLink.error).toEqual(failsWith("errors.studentInactive"));

    // Cannot promote to system_admin via Facility Users console.
    const sysPromote = await users.setRoles(fadminA, fadminAUser.id, [
      { id: pendingAUser.id, role: "system_admin", studentId: null },
    ]);
    expect(sysPromote.done).toEqual([]);
    expect(sysPromote.error).toEqual(failsWith("errors.invalidRole"));

    // facility_admin can keep own facility_admin role without hitting ownAdminRole.
    const keepSelf = await users.setRoles(fadminA, fadminAUser.id, [
      { id: fadminAUser.id, role: "facility_admin", studentId: null },
    ]);
    expect(keepSelf).toEqual({ done: [fadminAUser.id] });

    const stuBUser = await fx.studentAccount(stuBId, facB.id);
    await expect(users.setRollCallTaker(fadminA, stuBUser.id, true)).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );

    await expect(users.removePendingFromFacility(fadminA, pendingBUser.id)).rejects.toEqual(
      failsWith("errors.userAlreadyRemoved"),
    );
    await expect(users.removePendingFromFacility(fadminA, unassignedPendingUser.id)).rejects.toEqual(
      failsWith("errors.userAlreadyRemoved"),
    );

    // system_admin and inactive Facility admin cannot remove pending or list other users/students.
    await expect(users.removePendingFromFacility(sysAdmin, pendingAUser.id)).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    await expect(users.removePendingFromFacility(fadminInactive, pendingAUser.id)).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    expect((await users.listForAdmin(sysAdmin)).unlinkedStudents).toEqual([]);
    expect((await users.listForAdmin(fadminInactive)).unlinkedStudents).toEqual([]);
  });
});

describe("Roster, Cycles, and Search index isolation", () => {
  test("Students, Groups/Clubs, Cycles, and Search index return only caller active Facility records", async () => {
    const sharedName = uniqueName("SharedHouse");
    const grpA = await groups.create(fadminA, "group", { name: sharedName });
    const grpB = await groups.create(fadminB, "group", { name: sharedName });
    expect(grpA).not.toBe(grpB);
    try {

    // Students
    const activeA = await students.active(staffA, { groupId: null });
    expect(activeA.some((s) => s.id === stuAId)).toBe(true);
    expect(activeA.some((s) => s.id === stuBId)).toBe(false);
    expect(await students.byPublicId(staffA, stuAPublicId)).not.toBeNull();
    expect(await students.byPublicId(staffA, stuBPublicId)).toBeNull();
    await expect(students.update(fadminA, stuBId, { firstName: "Hack", lastName: "B", isActive: true })).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );
    await expect(students.remove(fadminA, stuBId)).rejects.toEqual(failsWith("errors.invalidSelection"));

    // Groups & memberships
    expect((await groups.getGroups(staffA)).some((g) => g.id === grpBId)).toBe(false);
    const svcGroupsA = await groups.getGroups(fx.db, facA.id);
    expect(svcGroupsA.some((g) => g.id === grpAId)).toBe(true);
    expect(svcGroupsA.some((g) => g.id === grpBId)).toBe(false);
    expect(await groups.detailByPublicId(staffA, "group", grpAPublicId)).not.toBeNull();
    expect(await groups.detail(staffA, "group", grpBId)).toBeNull();
    await expect(groups.setGroup(staffA, stuBId, grpAId)).rejects.toEqual(failsWith("errors.invalidSelection"));
    await expect(groups.setGroup(staffA, stuAId, grpBId)).rejects.toEqual(failsWith("errors.invalidGroup"));
    await expect(groups.setClubs(staffA, stuAId, [clubBId])).rejects.toEqual(failsWith("errors.invalidClub"));
    await expect(groups.join(staffA, clubAId, [stuBId])).rejects.toEqual(failsWith("errors.invalidSelection"));

    // Cycles: overlapping dates allowed across Facilities; isolated reads/writes.
    const cycA = await cycles.add(fadminA, { firstDay: "2098-07-01", lastDay: "2098-07-15" });
    const cycB = await cycles.add(fadminB, { firstDay: "2098-07-01", lastDay: "2098-07-15" });
    expect((await cycles.list(staffA)).map((c) => c.id)).toContain(cycA.id);
    expect((await cycles.list(staffA)).map((c) => c.id)).not.toContain(cycB.id);
    await expect(cycles.update(fadminA, cycB.id, { firstDay: "2098-07-02", lastDay: "2098-07-14" })).rejects.toEqual(
      failsWith("errors.cycleGone"),
    );
    await fx.db.from("cycles").delete().in("id", [cycA.id, cycB.id]);

    // Search index
    const searchA = await searchIndexResponse(staffA);
    expect(searchA.status).toBe(200);
    const bodyA = (await searchA.json()) as {
      students: Array<{ publicId: string }>;
      groups: Array<{ publicId: string }>;
    };
    expect(bodyA.students.some((s) => s.publicId === stuAPublicId)).toBe(true);
    expect(bodyA.students.some((s) => s.publicId === stuBPublicId)).toBe(false);
    expect(bodyA.groups.some((g) => g.publicId === grpAPublicId)).toBe(true);
    const { data: grpBRow } = await fx.db.from("groups").select("public_id").eq("id", grpBId).single();
    expect(bodyA.groups.some((g) => g.publicId === grpBRow!.public_id)).toBe(false);
    } finally {
      await fx.db.from("groups").delete().in("id", [grpA, grpB]);
    }
  });

  test.each([
    { name: "system_admin", getClient: () => sysAdmin },
    { name: "inactive Facility admin", getClient: () => fadminInactive },
    { name: "inactive Facility staff", getClient: () => staffInactive },
    { name: "inactive Facility student", getClient: () => studentInactive },
  ])("$name has zero operational Core DAL access", async ({ getClient }) => {
    const client = getClient();

    expect(await students.active(client, { groupId: null })).toEqual([]);
    expect(await students.byPublicId(client, stuAPublicId)).toBeNull();
    expect(await groups.getGroups(client)).toEqual([]);
    expect(await groups.detail(client, "group", grpAId)).toBeNull();
    expect(await cycles.list(client)).toEqual([]);
    expect(await announcements.listAnnouncements(client)).toEqual([]);
    expect((await notificationsServer.listInbox(client)).items).toEqual([]);
    expect(await notificationsServer.unreadCount(client)).toBe(0);

    expect((await searchIndexResponse(client)).status).toBe(403);
    expect((await notificationsServer.unreadCountResponse(client)).status).toBe(403);

    await expect(students.create(client, { firstName: "No", lastName: "Access" })).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    await expect(groups.create(client, "group", { name: uniqueName("NoAccess") })).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    await expect(cycles.add(client, { firstDay: "2098-08-01", lastDay: "2098-08-10" })).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    await expect(
      announcements.createAnnouncement(client, {
        title: "Blocked",
        body: "Blocked",
        audienceType: "everyone",
        groupId: null,
      }),
    ).rejects.toEqual(failsWith("errors.forbidden"));
  });
});

describe("Announcements, notification audience isolation, cron skipping, and transfer privacy", () => {
  test("Announcements deliver notifications only to sender Facility (including facility_admin) and isolate dismissals", async () => {
    const annA = await announcements.createAnnouncement(staffA, {
      title: "Alpha Only",
      body: "Message for Alpha.",
      audienceType: "everyone",
      groupId: null,
    });
    const annB = await announcements.createAnnouncement(staffB, {
      title: "Beta Only",
      body: "Message for Beta.",
      audienceType: "everyone",
      groupId: null,
    });

    const listA = await announcements.listAnnouncements(staffA);
    expect(listA.some((a) => a.id === annA.id)).toBe(true);
    expect(listA.some((a) => a.id === annB.id)).toBe(false);

    // Facility A facility_admin and student received Facility A announcement notification, NOT Facility B's.
    const [fadminAInbox, stuAInbox, fadminBInbox] = await Promise.all([
      notificationsServer.listInbox(fadminA),
      notificationsServer.listInbox(studentAClient),
      notificationsServer.listInbox(fadminB),
    ]);
    expect(fadminAInbox.items.some((n) => n.settle_key === `announcement:${annA.id}`)).toBe(true);
    expect(fadminAInbox.items.some((n) => n.settle_key === `announcement:${annB.id}`)).toBe(false);
    expect(stuAInbox.items.some((n) => n.settle_key === `announcement:${annA.id}`)).toBe(true);
    expect(fadminBInbox.items.some((n) => n.settle_key === `announcement:${annA.id}`)).toBe(false);

    // Cross-Facility edit, delete, and dismissal are denied as notFound.
    await expect(
      announcements.updateAnnouncement(staffA, annB.id, { title: "Hack", body: "Hack" }),
    ).rejects.toEqual(failsWith("announcements.errors.notFound"));
    await expect(announcements.deleteAnnouncement(staffA, annB.id)).rejects.toEqual(
      failsWith("announcements.errors.notFound"),
    );
    await expect(announcements.dismissAnnouncement(studentAClient, annB.id)).rejects.toEqual(
      failsWith("announcements.errors.notFound"),
    );
  });

  test("cron skips inactive Facility scheduled notifications and expired announcements", async () => {
    const sender = createNotificationSender(coreNotifications);
    const today = localDayKey(new Date());
    const tomorrow = nextDayKey(today);

    const schedA = await sender.schedule({
      kind: ANNOUNCEMENT_POSTED_KIND.id,
      audience: { type: "all_staff" },
      facilityId: facA.id,
      sendAt: new Date(Date.now() - 60_000),
      link: "/inbox",
      settleKey: `cron-active-${randomUUID()}`,
    });
    const schedInact = await sender.schedule({
      kind: ANNOUNCEMENT_POSTED_KIND.id,
      audience: { type: "all_staff" },
      facilityId: facInactive.id,
      sendAt: new Date(Date.now() - 60_000),
      link: "/inbox",
      settleKey: `cron-inact-${randomUUID()}`,
    });

    // Expired announcement notifications in active facA vs inactive facInactive
    const { data: annExpA } = await fx.db
      .from("announcements")
      .insert({
        facility_id: facA.id,
        title: "Expired Active",
        body: "Body",
        audience_type: "everyone",
        show_until: today,
      })
      .select()
      .single();
    const { data: annExpInact } = await fx.db
      .from("announcements")
      .insert({
        facility_id: facInactive.id,
        title: "Expired Inactive",
        body: "Body",
        audience_type: "everyone",
        show_until: today,
      })
      .select()
      .single();

    const { data: notifExpA } = await fx.db
      .from("notifications")
      .insert({
        facility_id: facA.id,
        user_id: staffAUser.id,
        module: "core",
        kind: ANNOUNCEMENT_POSTED_KIND.id,
        link: "/inbox",
        settle_key: `announcement:${annExpA!.id}`,
      })
      .select()
      .single();
    const { data: notifExpInact } = await fx.db
      .from("notifications")
      .insert({
        facility_id: facInactive.id,
        user_id: (await fx.db.from("profiles").select("id").eq("facility_id", facInactive.id).eq("role", "staff").single()).data!.id,
        module: "core",
        kind: ANNOUNCEMENT_POSTED_KIND.id,
        link: "/inbox",
        settle_key: `announcement:${annExpInact!.id}`,
      })
      .select()
      .single();

    const catalog: PushKindLookup = {
      get: (mod, kind) =>
        mod === "core" && kind === ANNOUNCEMENT_POSTED_KIND.id ? ANNOUNCEMENT_POSTED_KIND : undefined,
    };
    const transport: PushTransport = { async sendPush() { return "ok"; } };

    await deliverDueScheduledNotifications(catalog, {
      supabase: fx.db,
      transport,
      now: `${tomorrow}T00:05:00Z`,
    });

    const [{ data: afterSchedA }, { data: afterSchedInact }, { data: afterExpA }, { data: afterExpInact }] =
      await Promise.all([
        fx.db.from("scheduled_notifications").select("status").eq("id", schedA.id).single(),
        fx.db.from("scheduled_notifications").select("status").eq("id", schedInact.id).single(),
        fx.db.from("notifications").select("settled_at").eq("id", notifExpA!.id).single(),
        fx.db.from("notifications").select("settled_at").eq("id", notifExpInact!.id).single(),
      ]);

    expect(afterSchedA?.status).toBe("delivered");
    expect(afterSchedInact?.status).toBe("pending");
    expect(afterExpA?.settled_at).not.toBeNull();
    expect(afterExpInact?.settled_at).toBeNull();
  });

  test("User transferred from Facility A to Facility B sees zero Facility A notifications/dismissals and push badge counts only Facility B, while keeping preferences, push subscription, and onboarding", async () => {
    const stuTransferA = await fx.student({ firstName: "Transfer", lastName: "A", facilityId: facA.id });
    const stuTransferB = await fx.student({ firstName: "Transfer", lastName: "B", facilityId: facB.id });
    const transferUser = await fx.studentAccount(stuTransferA.id, facA.id);
    const transferClient = await signIn(transferUser);

    // Finish onboarding, set preference, register push subscription, dismiss Facility A announcement, receive Facility A notification.
    await onboarding.finishOnboarding(transferClient);
    expect(await onboarding.needsOnboarding(transferClient)).toBe(false);

    await notificationsServer.setNotificationPreference(
      transferClient,
      transferUser.id,
      { module: "core", kind: ANNOUNCEMENT_POSTED_KIND.id, pushEnabled: false },
      {
        catalog: {
          get: (m, k) =>
            m === "core" && k === ANNOUNCEMENT_POSTED_KIND.id
              ? { ...ANNOUNCEMENT_POSTED_KIND, module: "core", moduleLabel: "inbox.title" }
              : undefined,
        },
        shell: "student",
      },
    );

    const endpoint = `https://push.example.test/transfer-${randomUUID()}`;
    await notificationsServer.upsertPushSubscription(transferClient, {
      endpoint,
      p256dh: "pk-transfer",
      auth: "auth-transfer",
      locale: "en",
    });

    const annA = await announcements.createAnnouncement(staffA, {
      title: "FacA Transfer Ann",
      body: "Visible in FacA only",
      audienceType: "everyone",
      groupId: null,
    });
    await announcements.dismissAnnouncement(transferClient, annA.id);

    const inboxBefore = await notificationsServer.listInbox(transferClient);
    const notifA = inboxBefore.items.find((n) => n.settle_key === `announcement:${annA.id}`);
    expect(notifA).toBeDefined();
    expect(await notificationsServer.unreadCount(transferClient)).toBeGreaterThanOrEqual(1);

    // Transfer: revoke to pending -> clear facility -> join Facility B as Student.
    await fx.db
      .from("profiles")
      .update({ role: "pending", student_id: null, facility_id: null })
      .eq("id", transferUser.id);
    await fx.db
      .from("profiles")
      .update({ role: "student", facility_id: facB.id, student_id: stuTransferB.id })
      .eq("id", transferUser.id);

    // Zero Facility A inbox items, zero unread count, cannot mutate Facility A notification.
    expect((await notificationsServer.listInbox(transferClient)).items).toEqual([]);
    expect(await notificationsServer.unreadCount(transferClient)).toBe(0);
    await notificationsServer.markNotificationRead(transferClient, notifA!.id);
    const { data: untouchedNotifA } = await fx.db
      .from("notifications")
      .select("read_at")
      .eq("id", notifA!.id)
      .single();
    expect(untouchedNotifA?.read_at).toBeNull();

    // Facility A announcement & dismissal are completely hidden; preferences & onboarding remain intact.
    const annListInB = await announcements.listAnnouncements(transferClient, { student: true });
    expect(annListInB.some((a) => a.id === annA.id)).toBe(false);
    expect(await onboarding.needsOnboarding(transferClient)).toBe(false);
    const prefs = await notificationsServer.listNotificationPreferences(transferClient);
    expect(prefs).toEqual([
      {
        user_id: transferUser.id,
        module: "core",
        kind: ANNOUNCEMENT_POSTED_KIND.id,
        push_enabled: false,
      },
    ]);

    // Re-registering device in Facility B and receiving 1 notification in Facility B reports badge unreadCount = 1 (not counting Facility A!).
    await notificationsServer.upsertPushSubscription(transferClient, {
      endpoint,
      p256dh: "pk-transfer",
      auth: "auth-transfer",
      locale: "en",
    });
    expect(await notificationsServer.hasPushSubscription(transferClient, endpoint)).toBe(true);

    const sentPayloads: Array<{ subscription: PushSubscriptionTarget; payload: PushPayload }> = [];
    const transport: PushTransport = {
      async sendPush(subscription, payload) {
        sentPayloads.push({ subscription, payload });
        return "ok";
      },
    };
    const pushSender = createNotificationSender(
      {
        id: "core_push_test",
        notifications: [{ ...ANNOUNCEMENT_POSTED_KIND, id: "push_badge_check", pushEnabled: true }],
      },
      { transport },
    );
    await pushSender.send({
      kind: "push_badge_check",
      audience: { type: "user", userId: transferUser.id },
      facilityId: facB.id,
      link: "/me/inbox",
    });
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0].payload.unreadCount).toBe(1);
  });
});
