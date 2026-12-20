// Core Facility isolation on the paths that skip RLS (#301). RLS, RPC and trigger isolation, the
// system_admin and inactive-Facility denial, cron skipping and transfer privacy are covered in
// supabase/tests/core_tenant_isolation.test.sql; the DAL's error keys are covered in lib/users*.test.ts
// and lib/facilities.int.test.ts. These tests cover what TypeScript decides with the service-role
// client: which Facility a read is filtered to, and which Facility a Notification goes to.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, waitingAs, type TestUser, type UserClient } from "@/integration/fixtures";
import * as announcements from "@/lib/announcements-server";
import * as groups from "@/lib/groups";
import { createNotificationSender } from "@/lib/notification-sender";
import { ANNOUNCEMENT_POSTED_KIND } from "@/lib/notifications";
import * as notificationsServer from "@/lib/notifications-server";
import type { PushPayload, PushSubscriptionTarget, PushTransport } from "@/lib/push-delivery";
import * as users from "@/lib/users";
import * as waitingRoom from "@/lib/waiting-room";

const fx = setupFixtures();

let facA: { id: number; name: string };
let facB: { id: number; name: string };
let staffA: UserClient;
let fadminA: UserClient;
let fadminB: UserClient;
let fadminAUser: TestUser;
let fadminBUser: TestUser;

beforeAll(async () => {
  [facA, facB] = await Promise.all([
    fx.facility({ name: "Tenant A", isActive: true }),
    fx.facility({ name: "Tenant B", isActive: true }),
  ]);
  const staffAUser = await fx.staff(facA.id);
  [fadminAUser, fadminBUser] = await Promise.all([fx.facilityAdmin(facA.id), fx.facilityAdmin(facB.id)]);
  [staffA, fadminA, fadminB] = await Promise.all([staffAUser, fadminAUser, fadminBUser].map(signIn));
});

describe("Core Facility isolation without RLS", () => {
  test("getGroups with the service-role client returns only the given Facility's Groups", async () => {
    const [stuA, stuB] = await Promise.all([
      fx.student({ firstName: "Ada", lastName: "TenantA", facilityId: facA.id }),
      fx.student({ firstName: "Grace", lastName: "TenantB", facilityId: facB.id }),
    ]);
    const [grpA, grpB] = await Promise.all([
      fx.group("House A", [stuA.id], facA.id),
      fx.group("House B", [stuB.id], facB.id),
    ]);

    const ids = (await groups.getGroups(fx.db, facA.id)).map((g) => g.id);
    expect(ids).toContain(grpA.id);
    expect(ids).not.toContain(grpB.id);
  });

  test("an Announcement notifies its own Facility, facility_admin included, and no other", async () => {
    const ann = await announcements.createAnnouncement(staffA, {
      title: "Alpha Only",
      body: "Message for Alpha.",
      audienceType: "everyone",
      groupId: null,
    });
    const key = `announcement:${ann.id}`;

    const [inboxA, inboxB] = await Promise.all([
      notificationsServer.listInbox(fadminA),
      notificationsServer.listInbox(fadminB),
    ]);
    expect(inboxA.items.some((n) => n.settle_key === key)).toBe(true);
    expect(inboxB.items.some((n) => n.settle_key === key)).toBe(false);
  });

  test("after a transfer, the push badge counts only the new Facility's unread Notifications", async () => {
    const [stuA, stuB] = await Promise.all([
      fx.student({ firstName: "Transfer", lastName: "A", facilityId: facA.id }),
      fx.student({ firstName: "Transfer", lastName: "B", facilityId: facB.id }),
    ]);
    const user = await fx.studentAccount(stuA.id, facA.id);
    const client = await signIn(user);

    // An unread Notification left behind in Facility A.
    await fx.db.from("notifications").insert({
      facility_id: facA.id,
      user_id: user.id,
      module: "core",
      kind: ANNOUNCEMENT_POSTED_KIND.id,
      link: "/inbox",
      settle_key: `transfer-${randomUUID()}`,
    });

    // Transfer through the app: A revokes and removes the User, who joins B by code, and B approves.
    expect((await users.setRoles(fadminA, fadminAUser.id, [{ id: user.id, role: "pending", studentId: null }])).error).toBeUndefined();
    await users.removePendingFromFacility(fadminA, user.id);
    const { data: facBRow } = await fx.db.from("facilities").select("join_code").eq("id", facB.id).single();
    expect(await waitingRoom.joinFacilityByCode(client, facBRow!.join_code, waitingAs(user))).toEqual({
      facilityId: facB.id,
      facilityName: facB.name,
    });
    expect((await users.setRoles(fadminB, fadminBUser.id, [{ id: user.id, role: "student", studentId: stuB.id }])).error).toBeUndefined();

    const endpoint = `https://push.example.test/transfer-${randomUUID()}`;
    await notificationsServer.upsertPushSubscription(client, { endpoint, p256dh: "pk", auth: "auth", locale: "en" });

    const sent: Array<{ subscription: PushSubscriptionTarget; payload: PushPayload }> = [];
    const transport: PushTransport = {
      async sendPush(subscription, payload) {
        sent.push({ subscription, payload });
        return "ok";
      },
    };
    const sender = createNotificationSender(
      { id: "core_push_test", notifications: [{ ...ANNOUNCEMENT_POSTED_KIND, id: "push_badge_check", pushEnabled: true }] },
      { transport },
    );
    await sender.send({
      kind: "push_badge_check",
      audience: { type: "user", userId: user.id },
      facilityId: facB.id,
      link: "/me/inbox",
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].payload.unreadCount).toBe(1);
  });
});
