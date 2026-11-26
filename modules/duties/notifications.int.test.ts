// End-to-end Duties Notification & Web Push flow against local Supabase, real locale messages,
// the real Module registry, and the PushTransport / PushScheduler seams (Spec #134, Ticket #140).
// Drives only Duties' server-only commands (`plans.ts` & `duty-types.ts`), never Server Actions.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import {
  listInbox,
  setNotificationPreference,
  unreadCount,
  upsertPushSubscription,
} from "@/lib/notifications-server";
import type {
  PushPayload,
  PushScheduler,
  PushSubscriptionTarget,
  PushTransport,
} from "@/lib/push-delivery";
import en from "@/locales/en/messages.json";
import * as catalog from "@/modules/duties/duty-types";
import {
  DUTIES_CLEARED,
  DUTIES_STUDENT_LINK,
  DUTIES_UPDATED,
  dutyStudentSettleKey,
} from "@/modules/duties/notifications";
import * as plans from "@/modules/duties/plans";
import { notifications } from "@/modules/registry";

const fx = setupFixtures();
const i18nEn = createI18n(localeSettings("en"), en);

const madeDutyTypes: number[] = [];
const madePlans: number[] = [];

let admin: UserClient;
let staff: UserClient;

let adaId: number;
let benId: number;
let cyId: number;
let unlinkedId: number;
let inactiveId: number;

let adaUserId: string;
let benUserId: string;
let cyUserId: string;
let inactiveUserId: string;

let adaClient: UserClient;
let benClient: UserClient;
let cyClient: UserClient;
let inactiveClient: UserClient;

async function cleanupDutyPlans() {
  if (madePlans.length > 0) {
    await fx.db.from("duty_plans").delete().in("id", madePlans);
    madePlans.length = 0;
  }
  await fx.db.from("duty_plans").delete().in("status", ["draft", "active"]);
}

async function cleanupNotifications() {
  const userIds = [adaUserId, benUserId, cyUserId, inactiveUserId];
  await Promise.all([
    fx.db.from("notifications").delete().in("user_id", userIds),
    fx.db.from("push_subscriptions").delete().in("user_id", userIds),
    fx.db.from("notification_preferences").delete().in("user_id", userIds),
  ]);
}

function stubPush() {
  const sent: Array<{ subscription: PushSubscriptionTarget; payload: PushPayload }> = [];
  const pendingTasks: Array<() => Promise<void>> = [];
  const transport: PushTransport = {
    async sendPush(subscription, payload) {
      sent.push({ subscription, payload });
      return "ok";
    },
  };
  const schedule: PushScheduler = (task) => {
    pendingTasks.push(task);
  };
  const flush = async () => {
    const tasks = pendingTasks.splice(0);
    await Promise.all(tasks.map((t) => t()));
  };
  return { transport, schedule, sent, flush };
}

const uniqueEndpoint = (label: string) =>
  `https://push.example/duties-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function newDutyType(name: string) {
  const label = uniqueName(name);
  const id = await catalog.addDutyType(admin, { name: label });
  madeDutyTypes.push(id);
  return { id, name: label };
}

beforeAll(async () => {
  const [adminUser, staffUser, ada, ben, cy, unlinked, inactive] = await Promise.all([
    fx.admin(),
    fx.staff(),
    fx.student({ firstName: "Ada", lastName: "Notify" }),
    fx.student({ firstName: "Ben", lastName: "Notify" }),
    fx.student({ firstName: "Cy", lastName: "Notify" }),
    fx.student({ firstName: "Dora", lastName: "Unlinked" }),
    fx.student({ firstName: "Eli", lastName: "Inactive" }),
  ]);
  adaId = ada.id;
  benId = ben.id;
  cyId = cy.id;
  unlinkedId = unlinked.id;
  inactiveId = inactive.id;

  const [adaAcc, benAcc, cyAcc, inactiveAcc] = await Promise.all([
    fx.studentAccount(adaId),
    fx.studentAccount(benId),
    fx.studentAccount(cyId),
    fx.studentAccount(inactiveId),
  ]);
  adaUserId = adaAcc.id;
  benUserId = benAcc.id;
  cyUserId = cyAcc.id;
  inactiveUserId = inactiveAcc.id;

  [admin, staff, adaClient, benClient, cyClient, inactiveClient] = await Promise.all([
    signIn(adminUser),
    signIn(staffUser),
    signIn(adaAcc),
    signIn(benAcc),
    signIn(cyAcc),
    signIn(inactiveAcc),
  ]);
});

beforeEach(async () => {
  await cleanupDutyPlans();
  await cleanupNotifications();
  await fx.db.from("students").update({ is_active: true }).in("id", [adaId, benId, cyId, unlinkedId]);
  await fx.db.from("students").update({ is_active: false }).eq("id", inactiveId);
});

afterAll(async () => {
  await cleanupDutyPlans();
  await cleanupNotifications();
  if (madeDutyTypes.length > 0) {
    await fx.db.from("duty_types").delete().in("id", madeDutyTypes);
  }
});

describe("Duties Notifications on publish", () => {
  test("notifies only changed active linked Students, settles prior unread Duty Notifications, and stays silent on draft edits/discards", async () => {
    const kitchen = await newDutyType("Kitchen");
    const tea = await newDutyType("Tea");
    const hallway = await newDutyType("Hallway");

    // Draft creation, title edits, assignments, removals, and discard produce zero Notifications.
    const discardedId = await plans.createDutyPlanDraft(staff, { title: "Draft to discard" });
    madePlans.push(discardedId);
    await plans.updateDraftTitle(staff, discardedId, "Renamed draft");
    await plans.addDraftAssignment(staff, discardedId, kitchen.id, adaId);
    await plans.removeDraftAssignment(staff, discardedId, kitchen.id, adaId);
    await plans.discardDutyPlanDraft(staff, discardedId);

    expect(await unreadCount(adaClient)).toBe(0);
    expect(await unreadCount(benClient)).toBe(0);
    expect(await unreadCount(cyClient)).toBe(0);

    // Plan 1: Ada -> Kitchen + Tea, Ben -> Kitchen, Unlinked -> Hallway, Cy -> none.
    const plan1 = await plans.createDutyPlanDraft(staff, { title: "Plan 1" });
    madePlans.push(plan1);
    await plans.addDraftAssignment(staff, plan1, kitchen.id, adaId);
    await plans.addDraftAssignment(staff, plan1, tea.id, adaId);
    await plans.addDraftAssignment(staff, plan1, kitchen.id, benId);
    await plans.addDraftAssignment(staff, plan1, hallway.id, unlinkedId);

    // Still zero notifications before publish.
    expect(await unreadCount(adaClient)).toBe(0);
    expect(await unreadCount(benClient)).toBe(0);

    await plans.publishDutyPlanDraft(staff);

    // Ada receives exactly one duties_updated with ordered Duty names linking to /me/duties.
    const adaInbox1 = await listInbox(adaClient, { filter: "unread" });
    expect(adaInbox1.items).toHaveLength(1);
    const adaFirst = adaInbox1.items[0];
    expect(adaFirst).toMatchObject({
      module: "duties",
      kind: DUTIES_UPDATED,
      link: DUTIES_STUDENT_LINK,
      settle_key: dutyStudentSettleKey(adaId),
      params: { dutyNames: [kitchen.name, tea.name] },
    });
    expect(notifications.formatInbox(adaFirst, i18nEn)).toEqual({
      title: "Your duties were updated",
      body: `Your duties are now ${kitchen.name} and ${tea.name}.`,
    });

    // Ben receives exactly one duties_updated.
    const benInbox1 = await listInbox(benClient, { filter: "unread" });
    expect(benInbox1.items).toHaveLength(1);
    const benFirst = benInbox1.items[0];
    expect(benFirst).toMatchObject({
      module: "duties",
      kind: DUTIES_UPDATED,
      link: DUTIES_STUDENT_LINK,
      settle_key: dutyStudentSettleKey(benId),
      params: { dutyNames: [kitchen.name] },
    });

    // Cy (still unassigned) and Eli (inactive) receive nothing; Staff receives nothing.
    expect(await unreadCount(cyClient)).toBe(0);
    expect(await unreadCount(inactiveClient)).toBe(0);
    expect(
      (await listInbox(staff, { filter: "all" })).items.some((n) => n.module === "duties"),
    ).toBe(false);

    // Plan 2 (before Ada or Ben read Plan 1's Notification):
    // - Ada stays on Kitchen + Tea (unchanged -> NO new notification, old stays untouched)
    // - Ben moves to 0 duties (cleared -> old settled, 1 duties_cleared sent)
    // - Cy gains Hallway (updated -> 1 duties_updated sent)
    const plan2 = await plans.createDutyPlanDraft(staff, { title: "Plan 2" });
    madePlans.push(plan2);
    await plans.addDraftAssignment(staff, plan2, kitchen.id, adaId);
    await plans.addDraftAssignment(staff, plan2, tea.id, adaId);
    await plans.addDraftAssignment(staff, plan2, hallway.id, cyId);
    await plans.publishDutyPlanDraft(staff);

    // Ada was unchanged -> still only her original Notification (neither settled nor duplicated).
    const adaAllAfter2 = await listInbox(adaClient, { filter: "all" });
    expect(adaAllAfter2.items).toHaveLength(1);
    expect(adaAllAfter2.items[0].id).toBe(adaFirst.id);
    expect(adaAllAfter2.items[0].settled_at).toBeNull();

    // Ben had his duties cleared -> Plan 1's unread Notification was settled automatically
    // (without setting read_at) and replaced by one unread duties_cleared Notification.
    expect(await unreadCount(benClient)).toBe(1);
    const benAllAfter2 = await listInbox(benClient, { filter: "all" });
    expect(benAllAfter2.items).toHaveLength(2);
    const benLatest = benAllAfter2.items[0];
    const benPrevious = benAllAfter2.items.find((n) => n.id === benFirst.id);
    expect(benPrevious?.settled_at).not.toBeNull();
    expect(benPrevious?.read_at).toBeNull();
    expect(benLatest).toMatchObject({
      module: "duties",
      kind: DUTIES_CLEARED,
      link: DUTIES_STUDENT_LINK,
      settle_key: dutyStudentSettleKey(benId),
    });

    // Cy gained Hallway -> one unread duties_updated Notification.
    const cyInbox2 = await listInbox(cyClient, { filter: "unread" });
    expect(cyInbox2.items).toHaveLength(1);
    expect(cyInbox2.items[0]).toMatchObject({
      module: "duties",
      kind: DUTIES_UPDATED,
      link: DUTIES_STUDENT_LINK,
      settle_key: dutyStudentSettleKey(cyId),
      params: { dutyNames: [hallway.name] },
    });
  });
});

describe("Duties Notifications on Duty type retirement and Settings edits", () => {
  test("retiring an active Duty type settles & notifies affected Students (updated vs cleared); unused/draft-only retire and Settings edits emit nothing", async () => {
    const kitchen = await newDutyType("Kitchen retire");
    const tea = await newDutyType("Tea retire");
    const draftOnly = await newDutyType("Draft only");
    const unused = await newDutyType("Unused");

    // Publish active plan: Ada -> Kitchen + Tea, Ben -> Kitchen, Cy -> Tea, Eli (active then deactivated) -> Kitchen.
    await fx.db.from("students").update({ is_active: true }).eq("id", inactiveId);
    const plan1 = await plans.createDutyPlanDraft(staff, { title: "Active" });
    madePlans.push(plan1);
    await plans.addDraftAssignment(staff, plan1, kitchen.id, adaId);
    await plans.addDraftAssignment(staff, plan1, tea.id, adaId);
    await plans.addDraftAssignment(staff, plan1, kitchen.id, benId);
    await plans.addDraftAssignment(staff, plan1, tea.id, cyId);
    await plans.addDraftAssignment(staff, plan1, kitchen.id, inactiveId);
    await plans.publishDutyPlanDraft(staff);

    // Deactivate Eli after publishing so Eli sits inactive on the active plan.
    await fx.db.from("students").update({ is_active: false }).eq("id", inactiveId);
    await fx.db.from("notifications").delete().eq("user_id", inactiveUserId);

    // Remember initial unread Notification IDs from publish.
    const adaInitial = (await listInbox(adaClient, { filter: "unread" })).items[0];
    const benInitial = (await listInbox(benClient, { filter: "unread" })).items[0];
    const cyInitial = (await listInbox(cyClient, { filter: "unread" })).items[0];

    // Settings edits (name, instructions, order) send zero Notifications.
    const renamedTea = uniqueName("Tea renamed");
    await catalog.updateDutyType(admin, tea.id, { name: renamedTea, description: "Boil kettle" });
    await catalog.moveDutyType(admin, tea.id, true);

    // Retiring an unused Duty type or one assigned only in an open draft sends zero Notifications.
    const draft = await plans.createDutyPlanDraft(staff, { title: "Open draft" });
    madePlans.push(draft);
    await plans.addDraftAssignment(staff, draft, draftOnly.id, cyId);
    await catalog.retireDutyType(admin, unused.id, true);
    await catalog.retireDutyType(admin, draftOnly.id, true);
    await catalog.retireDutyType(admin, unused.id, false); // restoring also sends nothing

    expect((await listInbox(adaClient, { filter: "all" })).items.map((n) => n.id)).toEqual([adaInitial.id]);
    expect((await listInbox(benClient, { filter: "all" })).items.map((n) => n.id)).toEqual([benInitial.id]);
    expect((await listInbox(cyClient, { filter: "all" })).items.map((n) => n.id)).toEqual([cyInitial.id]);

    // Retiring Kitchen removes Ada, Ben, and inactive Eli from Kitchen on the active plan.
    await catalog.retireDutyType(admin, kitchen.id, true);

    // Ada still has Tea -> prior unread settled, 1 unread duties_updated naming renamedTea.
    expect(await unreadCount(adaClient)).toBe(1);
    const adaAll = await listInbox(adaClient, { filter: "all" });
    expect(adaAll.items).toHaveLength(2);
    expect(adaAll.items.find((n) => n.id === adaInitial.id)?.settled_at).not.toBeNull();
    expect(adaAll.items.find((n) => n.id === adaInitial.id)?.read_at).toBeNull();
    expect(adaAll.items[0]).toMatchObject({
      module: "duties",
      kind: DUTIES_UPDATED,
      link: DUTIES_STUDENT_LINK,
      settle_key: dutyStudentSettleKey(adaId),
      params: { dutyNames: [renamedTea] },
    });

    // Ben had only Kitchen -> prior unread settled, 1 unread duties_cleared.
    expect(await unreadCount(benClient)).toBe(1);
    const benAll = await listInbox(benClient, { filter: "all" });
    expect(benAll.items).toHaveLength(2);
    expect(benAll.items.find((n) => n.id === benInitial.id)?.settled_at).not.toBeNull();
    expect(benAll.items[0]).toMatchObject({
      module: "duties",
      kind: DUTIES_CLEARED,
      link: DUTIES_STUDENT_LINK,
      settle_key: dutyStudentSettleKey(benId),
    });

    // Cy was only on Tea -> untouched (still only cyInitial, unsettled).
    const cyAll = await listInbox(cyClient, { filter: "all" });
    expect(cyAll.items).toHaveLength(1);
    expect(cyAll.items[0].id).toBe(cyInitial.id);
    expect(cyAll.items[0].settled_at).toBeNull();

    // Inactive Eli receives nothing.
    expect(await unreadCount(inactiveClient)).toBe(0);

    // Restoring Kitchen afterwards sends zero Notifications.
    await catalog.retireDutyType(admin, kitchen.id, false);
    expect((await listInbox(adaClient, { filter: "all" })).items).toHaveLength(2);
    expect((await listInbox(benClient, { filter: "all" })).items).toHaveLength(2);
  });
});

describe("Duties Web Push delivery", () => {
  test("delivers personal-data-free push payloads in each device's stored locale after response and respects per-kind opt-out", async () => {
    const secretKitchen = await newDutyType("Secret Kitchen Chore");
    const secretTea = await newDutyType("Secret Tea Chore");

    const adaEndpoint = uniqueEndpoint("ada-tr");
    const benEndpoint = uniqueEndpoint("ben-de");
    const cyEndpoint = uniqueEndpoint("cy-en");

    await Promise.all([
      upsertPushSubscription(adaClient, { endpoint: adaEndpoint, p256dh: "k1", auth: "a1", locale: "tr" }),
      upsertPushSubscription(benClient, { endpoint: benEndpoint, p256dh: "k2", auth: "a2", locale: "de" }),
      upsertPushSubscription(cyClient, { endpoint: cyEndpoint, p256dh: "k3", auth: "a3", locale: "en" }),
    ]);

    // Cy opts out of Web Push for duties_updated (keeps duties_cleared enabled by default).
    await setNotificationPreference(cyClient, cyUserId, {
      module: "duties",
      kind: DUTIES_UPDATED,
      pushEnabled: false,
    });

    const push = stubPush();

    // Publish plan1: Ada -> Secret Kitchen, Ben -> Secret Kitchen + Secret Tea, Cy -> Secret Kitchen.
    const plan1 = await plans.createDutyPlanDraft(staff, { title: "Push Plan 1" });
    madePlans.push(plan1);
    await plans.addDraftAssignment(staff, plan1, secretKitchen.id, adaId);
    await plans.addDraftAssignment(staff, plan1, secretKitchen.id, benId);
    await plans.addDraftAssignment(staff, plan1, secretTea.id, benId);
    await plans.addDraftAssignment(staff, plan1, secretKitchen.id, cyId);

    await plans.publishDutyPlanDraft(staff, {
      notifications: { transport: push.transport, schedule: push.schedule },
    });

    // Scheduled post-response: nothing sent until tasks flush.
    expect(push.sent).toEqual([]);
    await push.flush();

    // Ada (tr) and Ben (de) received personal-data-free pushes; Cy opted out of duties_updated push
    // while still receiving the inbox record.
    expect(push.sent.filter((s) => s.subscription.endpoint === adaEndpoint).map((s) => s.payload)).toEqual([
      {
        title: "Görevleriniz güncellendi",
        body: "Görevinizi görmek için Görevlerim sayfasını açın.",
        link: DUTIES_STUDENT_LINK,
      },
    ]);
    expect(push.sent.filter((s) => s.subscription.endpoint === benEndpoint).map((s) => s.payload)).toEqual([
      {
        title: "Deine Dienste wurden aktualisiert",
        body: "Öffne Meine Dienste, um deine Zuteilung zu sehen.",
        link: DUTIES_STUDENT_LINK,
      },
    ]);
    expect(push.sent.filter((s) => s.subscription.endpoint === cyEndpoint)).toEqual([]);
    expect(await unreadCount(cyClient)).toBe(1);

    // Zero Student names or Duty names anywhere in any push payload.
    const serialized1 = JSON.stringify(push.sent);
    expect(serialized1).not.toMatch(/Ada|Ben|Cy|Notify|Secret Kitchen Chore|Secret Tea Chore/);

    // Retire Secret Kitchen:
    // - Ada goes from [Secret Kitchen] -> [] => duties_cleared (tr)
    // - Ben goes from [Secret Kitchen, Secret Tea] -> [Secret Tea] => duties_updated (de)
    // - Cy goes from [Secret Kitchen] -> [] => duties_cleared (en, still enabled!)
    push.sent.length = 0;
    await catalog.retireDutyType(admin, secretKitchen.id, true, {
      notifications: { transport: push.transport, schedule: push.schedule },
    });
    expect(push.sent).toEqual([]);
    await push.flush();

    expect(push.sent.filter((s) => s.subscription.endpoint === adaEndpoint).map((s) => s.payload)).toEqual([
      {
        title: "Görevler kaldırıldı",
        body: "Durumunuzu görmek için Görevlerim sayfasını açın.",
        link: DUTIES_STUDENT_LINK,
      },
    ]);
    expect(push.sent.filter((s) => s.subscription.endpoint === benEndpoint).map((s) => s.payload)).toEqual([
      {
        title: "Deine Dienste wurden aktualisiert",
        body: "Öffne Meine Dienste, um deine Zuteilung zu sehen.",
        link: DUTIES_STUDENT_LINK,
      },
    ]);
    expect(push.sent.filter((s) => s.subscription.endpoint === cyEndpoint).map((s) => s.payload)).toEqual([
      {
        title: "Duties cleared",
        body: "Open My duties to check your assignments.",
        link: DUTIES_STUDENT_LINK,
      },
    ]);

    const serialized2 = JSON.stringify(push.sent);
    expect(serialized2).not.toMatch(/Ada|Ben|Cy|Notify|Secret Kitchen Chore|Secret Tea Chore/);
  });
});
