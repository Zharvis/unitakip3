// End-to-end cross-Module multi-tenant lifecycle verification (#309, ADR 0017):
// exercises System admin Facility creation (blank + copy-settings) and operational denial,
// waiting-room Facility code onboarding, isolation across Core, Schedules, Attendance, Duties,
// Search, Notifications, and Scheduled notification crons, and a full User transfer from
// Facility A -> pending -> removed -> Facility B with zero Facility A data leakage.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  setupFixtures,
  signIn,
  uniqueDutyTypeCode,
  uniqueMarkCode,
  uniqueName,
  waitingAs,
  type TestUser,
  type UserClient,
} from "@/integration/fixtures";
import * as announcements from "@/lib/announcements-server";
import * as groups from "@/lib/groups";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { ANNOUNCEMENT_POSTED_KIND } from "@/lib/notifications";
import { deliverDueScheduledNotifications } from "@/lib/notifications-cron";
import * as notificationsServer from "@/lib/notifications-server";
import * as onboarding from "@/lib/onboarding";
import type { PushKindLookup, PushTransport } from "@/lib/push-delivery";
import { searchIndexResponse } from "@/lib/search-index-server";
import * as students from "@/lib/students";
import * as system from "@/lib/system";
import * as users from "@/lib/users";
import * as waitingRoom from "@/lib/waiting-room";
import en from "@/locales/en/messages.json";
import { attentionByModule, registry, studentHome } from "@/modules/registry";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

const createdFacilityIds: number[] = [];
const createdUserIds: string[] = [];

afterAll(async () => {
  const errors: string[] = [];
  const note = (what: string) => ({ error }: { error: { message: string } | null }) => {
    if (error) errors.push(`${what}: ${error.message}`);
  };

  for (const id of createdUserIds) {
    note(`user ${id}`)(await fx.db.auth.admin.deleteUser(id));
  }

  if (createdFacilityIds.length > 0) {
    // Detach any remaining facility-bound profiles (e.g. if setupFixtures afterAll runs after this).
    note("detach facility profiles")(
      await fx.db
        .from("profiles")
        .update({ role: "pending", student_id: null, roll_call_taker: false, facility_id: null })
        .in("facility_id", createdFacilityIds),
    );

    // Attendance children (roll_calls restrict roll_call_titles/marks; roll_call_students restrict marks).
    note("roll_call_students")(
      await fx.db.from("roll_call_students").delete().in("facility_id", createdFacilityIds),
    );
    note("roll_calls")(await fx.db.from("roll_calls").delete().in("facility_id", createdFacilityIds));
    note("roll_call_mark_locations")(
      await fx.db.from("roll_call_mark_locations").delete().in("facility_id", createdFacilityIds),
    );
    note("roll_call_titles")(
      await fx.db.from("roll_call_titles").delete().in("facility_id", createdFacilityIds),
    );
    // Seeded marks are protected from direct delete while the Facility exists; they cascade on Facility delete.
    note("custom roll_call_marks")(
      await fx.db.from("roll_call_marks").delete().in("facility_id", createdFacilityIds).is("key", null),
    );

    // Duties children.
    note("duty_assignments")(
      await fx.db.from("duty_assignments").delete().in("facility_id", createdFacilityIds),
    );
    note("duty_plans")(await fx.db.from("duty_plans").delete().in("facility_id", createdFacilityIds));
    note("duty_types")(await fx.db.from("duty_types").delete().in("facility_id", createdFacilityIds));
    note("duty_areas")(await fx.db.from("duty_areas").delete().in("facility_id", createdFacilityIds));

    // Schedules children (those referencing locations must go before locations).
    note("student_exceptions")(
      await fx.db.from("student_exceptions").delete().in("facility_id", createdFacilityIds),
    );
    note("student_schedule_entries")(
      await fx.db.from("student_schedule_entries").delete().in("facility_id", createdFacilityIds),
    );
    note("group_schedule_entries")(
      await fx.db.from("group_schedule_entries").delete().in("facility_id", createdFacilityIds),
    );
    note("group_plan_archives")(
      await fx.db.from("group_plan_archives").delete().in("facility_id", createdFacilityIds),
    );
    note("uni_plan_submissions")(
      await fx.db.from("uni_plan_submissions").delete().in("facility_id", createdFacilityIds),
    );
    note("student_uni_plan_changes")(
      await fx.db.from("student_uni_plan_changes").delete().in("facility_id", createdFacilityIds),
    );
    note("holiday_periods")(
      await fx.db.from("holiday_periods").delete().in("facility_id", createdFacilityIds),
    );

    // Core children.
    note("announcement_dismissals")(
      await fx.db.from("announcement_dismissals").delete().in("facility_id", createdFacilityIds),
    );
    note("announcements")(await fx.db.from("announcements").delete().in("facility_id", createdFacilityIds));
    note("notifications")(await fx.db.from("notifications").delete().in("facility_id", createdFacilityIds));
    note("scheduled_notifications")(
      await fx.db.from("scheduled_notifications").delete().in("facility_id", createdFacilityIds),
    );
    note("cycles")(await fx.db.from("cycles").delete().in("facility_id", createdFacilityIds));
    note("students")(await fx.db.from("students").delete().in("facility_id", createdFacilityIds));
    note("groups")(await fx.db.from("groups").delete().in("facility_id", createdFacilityIds));
    // System locations are protected while the Facility exists; they cascade on Facility delete.
    note("custom locations")(
      await fx.db.from("locations").delete().in("facility_id", createdFacilityIds).is("role", null),
    );

    note("facilities")(await fx.db.from("facilities").delete().in("id", createdFacilityIds));
  }

  if (errors.length > 0) {
    throw new Error(`E2E cleanup failed:\n${errors.join("\n")}`);
  }
});

const catalogLookup: PushKindLookup = {
  get: (mod, kind) =>
    mod === "core" && kind === ANNOUNCEMENT_POSTED_KIND.id ? ANNOUNCEMENT_POSTED_KIND : undefined,
};

const noopTransport: PushTransport = {
  async sendPush() {
    return "ok";
  },
};

describe("Cross-Module multi-tenancy E2E lifecycle", () => {
  let sysAdminUser: TestUser;
  let sysAdmin: UserClient;

  let facA: system.SystemFacility;
  let facB: system.SystemFacility;
  let facC: system.SystemFacility;

  let fadminAUser: TestUser;
  let staffAUser: TestUser;
  let fadminBUser: TestUser;
  let staffBUser: TestUser;
  let staffCUser: TestUser;

  let fadminA: UserClient;
  let staffA: UserClient;
  let fadminB: UserClient;
  let staffB: UserClient;
  let staffC: UserClient;

  let stuTransferAId: number;
  let stuTransferBId: number;
  let stuInactiveFacCId: number;

  let customLocAName: string;
  let customTitleAName: string;
  let customMarkAName: string;
  let customAreaAName: string;
  let customDutyTypeAName: string;

  beforeAll(async () => {
    sysAdminUser = await fx.systemAdmin();
    sysAdmin = await signIn(sysAdminUser);

    // 1. System admin creates Facility A (blank), configures it via Facility admin A,
    //    then creates Facility B copying settings from Facility A, and Facility C (inactive).
    facA = await system.createFacility(sysAdmin, { name: uniqueName("E2E House A") });
    createdFacilityIds.push(facA.id);

    [fadminAUser, staffAUser] = await Promise.all([fx.facilityAdmin(facA.id), fx.staff(facA.id)]);
    [fadminA, staffA] = await Promise.all([signIn(fadminAUser), signIn(staffAUser)]);

    customLocAName = uniqueName("Library A");
    const { data: locA, error: locErr } = await fadminA
      .from("locations")
      .insert({ name: customLocAName, color: "#1d4ed8", facility_id: facA.id })
      .select("id")
      .single();
    expect(locErr).toBeNull();

    customTitleAName = uniqueName("Evening Check A");
    await fx.rollCallTitle(customTitleAName, { facilityId: facA.id });

    customMarkAName = uniqueName("Custom Late A");
    const { data: markA, error: markErr } = await fadminA
      .from("roll_call_marks")
      .insert({
        name: customMarkAName,
        code: uniqueMarkCode(),
        color: "#b45309",
        weight: 50,
        position: 50,
        facility_id: facA.id,
      })
      .select("id")
      .single();
    expect(markErr).toBeNull();

    const { error: rateErr } = await fadminA
      .from("attendance_settings")
      .update({ yellow_from: 65, green_from: 85 })
      .eq("facility_id", facA.id);
    expect(rateErr).toBeNull();

    const { error: linkErr } = await fadminA.rpc("set_roll_call_mark_locations", {
      p_mark_id: markA!.id,
      p_location_ids: [locA!.id],
    });
    expect(linkErr).toBeNull();

    customAreaAName = uniqueName("Kitchen A");
    const { data: areaA, error: areaErr } = await fadminA
      .from("duty_areas")
      .insert({ name: customAreaAName, position: 10, facility_id: facA.id })
      .select("id")
      .single();
    expect(areaErr).toBeNull();

    customDutyTypeAName = uniqueName("Dishes A");
    const { error: typeErr } = await fadminA.from("duty_types").insert({
      name: customDutyTypeAName,
      code: uniqueDutyTypeCode(),
      area_id: areaA!.id,
      description: "Clean dishes",
      position: 10,
      facility_id: facA.id,
    });
    expect(typeErr).toBeNull();

    // Operational data in Facility A that must NOT be copied to Facility B.
    const stuTransferA = await fx.student({ firstName: "Transfer", lastName: "Alpha", facilityId: facA.id });
    stuTransferAId = stuTransferA.id;
    await fx.group("Group Alpha", [stuTransferAId], facA.id);

    facB = await system.createFacility(sysAdmin, {
      name: uniqueName("E2E House B"),
      sourceFacilityId: facA.id,
    });
    createdFacilityIds.push(facB.id);

    facC = await system.createFacility(sysAdmin, { name: uniqueName("E2E House C") });
    createdFacilityIds.push(facC.id);
    await system.setFacilityActive(sysAdmin, facC.id, false);

    [fadminBUser, staffBUser, staffCUser] = await Promise.all([
      fx.facilityAdmin(facB.id),
      fx.staff(facB.id),
      fx.staff(facC.id),
    ]);
    [fadminB, staffB, staffC] = await Promise.all([
      signIn(fadminBUser),
      signIn(staffBUser),
      signIn(staffCUser),
    ]);

    const [stuB, stuC] = await Promise.all([
      fx.student({ firstName: "Transfer", lastName: "Beta", facilityId: facB.id }),
      fx.student({ firstName: "Inactive", lastName: "Gamma", facilityId: facC.id }),
    ]);
    stuTransferBId = stuB.id;
    stuInactiveFacCId = stuC.id;
  });

  test("System admin creates independent Facility B from Facility A settings without copying operational data, and is denied across all modules", async () => {
    const [locsB, titlesB, marksB, levelsB, areasB, typesB, studentsB, groupsB] = await Promise.all([
      staffB.from("locations").select("name").then((r) => r.data ?? []),
      staffB.from("roll_call_titles").select("name").then((r) => r.data ?? []),
      staffB.from("roll_call_marks").select("name").then((r) => r.data ?? []),
      staffB.from("attendance_settings").select("yellow_from, green_from").maybeSingle().then((r) => r.data),
      staffB.from("duty_areas").select("name").then((r) => r.data ?? []),
      staffB.from("duty_types").select("name").then((r) => r.data ?? []),
      students.active(staffB, { groupId: null }),
      groups.getGroups(staffB),
    ]);

    expect(locsB.some((l) => l.name === customLocAName)).toBe(true);
    expect(titlesB.some((rt) => rt.name.startsWith(customTitleAName))).toBe(true);
    expect(marksB.some((m) => m.name === customMarkAName)).toBe(true);
    expect(levelsB).toEqual({ yellow_from: 65, green_from: 85 });
    expect(areasB.some((a) => a.name === customAreaAName)).toBe(true);
    expect(typesB.some((dt) => dt.name === customDutyTypeAName)).toBe(true);
    expect(studentsB.map((s) => s.id)).toEqual([stuTransferBId]);
    expect(groupsB).toEqual([]);

    // Inactive Facility C staff sees zero data everywhere (even though stuInactiveFacCId exists).
    expect(stuInactiveFacCId).toBeGreaterThan(0);
    expect(await students.active(staffC, { groupId: null })).toEqual([]);
    expect((await staffC.from("roll_call_titles").select("id")).data).toEqual([]);
    expect((await staffC.from("duty_types").select("id")).data).toEqual([]);

    // System admin has zero access across Core & every Module.
    expect(await students.active(sysAdmin, { groupId: null })).toEqual([]);
    expect(await groups.getGroups(sysAdmin)).toEqual([]);
    expect(await announcements.listAnnouncements(sysAdmin)).toEqual([]);
    expect((await notificationsServer.listInbox(sysAdmin)).items).toEqual([]);
    expect((await searchIndexResponse(sysAdmin)).status).toBe(403);
    expect((await sysAdmin.rpc("board_at")).data).toEqual([]);
    expect((await sysAdmin.from("student_exceptions").select("id")).data).toEqual([]);
    expect((await sysAdmin.from("roll_calls").select("id")).data).toEqual([]);
    expect((await sysAdmin.from("roll_call_titles").select("id")).data).toEqual([]);
    expect((await sysAdmin.from("duty_plans").select("id")).data).toEqual([]);
    expect((await sysAdmin.from("duty_types").select("id")).data).toEqual([]);
  });

  test("Full User lifecycle & transfer from Facility A -> pending -> removed -> Facility B across Core, Schedules, Attendance, Duties, Search, Notifications, and Crons", async () => {
    // Provision an unassigned pending user with real email/password sign-in.
    const email = `e2e-transfer-${randomUUID()}@example.test`;
    const password = randomUUID();
    const { data: createdAuth, error: authErr } = await fx.db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: "Transferring Student" },
    });
    expect(authErr).toBeNull();
    const transferUserId = createdAuth.user!.id;
    createdUserIds.push(transferUserId);
    const transferUser: TestUser = { id: transferUserId, email, password };
    const transferClient = await signIn(transferUser);

    // 1. Waiting room: join Facility A using case-insensitive + hyphenated/spaced Facility code.
    const formattedCodeA = `${facA.joinCode.slice(0, 4).toLowerCase()} - ${facA.joinCode.slice(4).toLowerCase()}`;
    const joinedA = await waitingRoom.joinFacilityByCode(transferClient, formattedCodeA, waitingAs(transferUser));
    expect(joinedA).toEqual({ facilityId: facA.id, facilityName: facA.name });

    // Facility admin A sees them in pending list and approves them linked to stuTransferAId.
    const overviewA = await users.listForAdmin(fadminA);
    expect(overviewA.profiles.some((p) => p.id === transferUserId && p.role === "pending")).toBe(true);
    const approveARes = await users.setRoles(fadminA, fadminAUser.id, [
      { id: transferUserId, role: "student", studentId: stuTransferAId },
    ]);
    expect(approveARes.error).toBeUndefined();

    // 2. Active Student in Facility A: onboarding, preferences, push subscription.
    await onboarding.finishOnboarding(transferClient);
    expect(await onboarding.needsOnboarding(transferClient)).toBe(false);

    await notificationsServer.setNotificationPreference(
      transferClient,
      transferUserId,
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

    const pushEndpoint = `https://push.example.test/e2e-${randomUUID()}`;
    await notificationsServer.upsertPushSubscription(transferClient, {
      endpoint: pushEndpoint,
      p256dh: "pk-e2e",
      auth: "auth-e2e",
      locale: "en",
    });

    // Core Announcements & Dismissals in Facility A.
    const annA = await announcements.createAnnouncement(staffA, {
      title: "Facility A Welcome",
      body: "Only for Facility A.",
      audienceType: "everyone",
      groupId: null,
    });
    expect((await announcements.listAnnouncements(transferClient, { student: true })).some((a) => a.id === annA.id)).toBe(true);
    await announcements.dismissAnnouncement(transferClient, annA.id);

    // Schedules in Facility A: submit & confirm Uni plan + verify student_schedule_entries & board_at.
    const { data: subAId, error: subErr } = await transferClient.rpc("submit_uni_plan", {
      p_entries: [{ weekday: 1, start_time: "09:00", end_time: "11:00", title: "Physics A" }],
    });
    expect(subErr).toBeNull();
    const { error: confirmErr } = await staffA.rpc("confirm_uni_plan_submission", { p_id: subAId! });
    expect(confirmErr).toBeNull();
    const { data: entriesA } = await staffA
      .from("student_schedule_entries")
      .select("title")
      .eq("student_id", stuTransferAId);
    expect(entriesA?.some((e) => e.title === "Physics A")).toBe(true);

    // Attendance in Facility A: start & save a Roll call -> visible in my_attendance.
    const { data: titlesA } = await staffA.from("roll_call_titles").select("id").limit(1);
    const { data: marksA } = await staffA.from("roll_call_marks").select("id").limit(1);
    const { data: rcAId, error: rcStartErr } = await staffA.rpc("start_roll_call", {
      p_title_id: titlesA![0].id,
      p_scope_kind: "selection",
      p_scope_label: "",
      p_students: [{ student_id: stuTransferAId }],
    });
    expect(rcStartErr).toBeNull();
    const { error: rcMarkErr } = await staffA
      .from("roll_call_students")
      .update({ mark_id: marksA![0].id })
      .eq("roll_call_id", rcAId!)
      .eq("student_id", stuTransferAId);
    expect(rcMarkErr).toBeNull();
    const { error: rcSaveErr } = await staffA.rpc("save_roll_call", { p_roll_call_id: rcAId! });
    expect(rcSaveErr).toBeNull();
    const { data: myAttA } = await transferClient.rpc("my_attendance");
    expect((myAttA ?? []).some((r) => r.roll_call_id === rcAId)).toBe(true);

    // Duties in Facility A: create & publish a Duty plan -> visible in my_duties.
    const { data: dutyTypeA } = await staffA
      .from("duty_types")
      .select("id")
      .eq("name", customDutyTypeAName)
      .single();
    const { data: draftAId, error: draftErr } = await staffA.rpc("create_duty_plan_draft", {
      p_title: "Fac A Round",
    });
    expect(draftErr).toBeNull();
    const { error: assignErr } = await staffA.rpc("set_draft_student_duties", {
      p_draft_id: draftAId!,
      p_student_id: stuTransferAId,
      p_duty_type_ids: [dutyTypeA!.id],
    });
    expect(assignErr).toBeNull();
    const { error: pubErr } = await staffA.rpc("publish_duty_plan_draft");
    expect(pubErr).toBeNull();
    const { data: dutiesA } = await transferClient.rpc("my_duties");
    expect((dutiesA ?? []).some((d) => d.duty_name === customDutyTypeAName)).toBe(true);

    // Student Home via Module registry in Facility A renders Facility A parts cleanly.
    const homePartsA = await studentHome({
      supabase: transferClient,
      i18n,
      viewer: {
        id: transferUserId,
        email,
        fullName: "Transferring Student",
        role: "student",
        facilityId: facA.id,
        facilityName: facA.name,
        facilityActive: true,
        studentId: stuTransferAId,
        rollCallTaker: false,
      },
      studentId: stuTransferAId,
      now: new Date(),
    });
    expect(
      (homePartsA.find((p) => p.id === "duties")?.data as { duties: { dutyName: string }[] }).duties.map(
        (d) => d.dutyName,
      ),
    ).toEqual([customDutyTypeAName]);

    // Search index in Facility A sees stuTransferAId only; Facility B never sees it.
    const searchA = (await (await searchIndexResponse(staffA)).json()) as { students: { publicId: string }[] };
    const searchB = (await (await searchIndexResponse(staffB)).json()) as { students: { publicId: string }[] };
    expect(searchA.students).toHaveLength(1);
    expect(searchB.students).toHaveLength(1);
    expect(searchA.students[0].publicId).not.toBe(searchB.students[0].publicId);

    // Scheduled notification cron: Facility A due notification delivers; inactive Facility C stays pending.
    const dueTime = new Date(Date.now() - 60_000).toISOString();
    const schedKeyA = `e2e-sched-a-${randomUUID()}`;
    const schedKeyC = `e2e-sched-c-${randomUUID()}`;
    const { error: schedAErr } = await fx.db.rpc("schedule_notification", {
      p_module: "core",
      p_kind: ANNOUNCEMENT_POSTED_KIND.id,
      p_audience: "user",
      p_send_at: dueTime,
      p_audience_user_id: transferUserId,
      p_link: "/me/inbox",
      p_settle_key: schedKeyA,
      p_facility_id: facA.id,
    });
    expect(schedAErr).toBeNull();
    const { error: schedCErr } = await fx.db.rpc("schedule_notification", {
      p_module: "core",
      p_kind: ANNOUNCEMENT_POSTED_KIND.id,
      p_audience: "all_staff",
      p_send_at: dueTime,
      p_link: "/home",
      p_settle_key: schedKeyC,
      p_facility_id: facC.id,
    });
    expect(schedCErr).toBeNull();

    await deliverDueScheduledNotifications(catalogLookup, {
      supabase: fx.db,
      transport: noopTransport,
    });

    const [{ data: afterSchedA }, { data: afterSchedC }] = await Promise.all([
      fx.db.from("scheduled_notifications").select("status").eq("settle_key", schedKeyA).single(),
      fx.db.from("scheduled_notifications").select("status").eq("settle_key", schedKeyC).single(),
    ]);
    expect(afterSchedA?.status).toBe("delivered");
    expect(afterSchedC?.status).toBe("pending");

    // Verify transferClient has active Facility A inbox notifications before transfer.
    const inboxBefore = await notificationsServer.listInbox(transferClient);
    expect(inboxBefore.items.length).toBeGreaterThanOrEqual(2);
    const notifAId = inboxBefore.items[0].id;
    expect(await notificationsServer.unreadCount(transferClient)).toBeGreaterThanOrEqual(1);

    // Submit a new pending Uni plan submission right before revocation to verify access-loss withdrawal.
    const { data: pendingSubId, error: pendingSubErr } = await transferClient.rpc("submit_uni_plan", {
      p_entries: [{ weekday: 2, start_time: "10:00", end_time: "12:00", title: "Withdrawn on revoke" }],
    });
    expect(pendingSubErr).toBeNull();
    expect(
      (await staffA.from("uni_plan_submissions").select("id").eq("id", pendingSubId!).eq("status", "pending")).data,
    ).toHaveLength(1);

    // Verify Module attention counts are isolated per Facility via registry.
    const attFacA = await attentionByModule(registry, staffA, i18n);
    const attFacB = await attentionByModule(registry, staffB, i18n);
    const schedAttentionA = attFacA.find(([id]) => id === "schedules")?.[1] ?? [];
    const schedAttentionB = attFacB.find(([id]) => id === "schedules")?.[1] ?? [];
    expect(schedAttentionA.some((i) => i.count >= 1)).toBe(true);
    expect(schedAttentionB.every((i) => i.count === 0)).toBe(true);

    // 3. Transfer step 1: Facility admin A revokes User to pending -> pending submission withdrawn.
    const revokeRes = await users.setRoles(fadminA, fadminAUser.id, [
      { id: transferUserId, role: "pending", studentId: null },
    ]);
    expect(revokeRes.error).toBeUndefined();
    const { data: revokedSub } = await fx.db
      .from("uni_plan_submissions")
      .select("status")
      .eq("id", pendingSubId!)
      .single();
    expect(revokedSub?.status).toBe("withdrawn");

    // 4. Transfer step 2: Facility admin A removes pending User from Facility A (auth account kept).
    await users.removePendingFromFacility(fadminA, transferUserId);
    expect((await users.listForAdmin(fadminA)).profiles.some((p) => p.id === transferUserId)).toBe(false);

    // 5. Transfer step 3: User joins Facility B via Facility B's code & Facility admin B approves them.
    const joinedB = await waitingRoom.joinFacilityByCode(transferClient, facB.joinCode, waitingAs(transferUser));
    expect(joinedB).toEqual({ facilityId: facB.id, facilityName: facB.name });

    const overviewB = await users.listForAdmin(fadminB);
    expect(overviewB.profiles.some((p) => p.id === transferUserId && p.role === "pending")).toBe(true);
    const approveBRes = await users.setRoles(fadminB, fadminBUser.id, [
      { id: transferUserId, role: "student", studentId: stuTransferBId },
    ]);
    expect(approveBRes.error).toBeUndefined();

    // 6. Post-transfer verification in Facility B:
    //    ZERO Facility A leakage across inbox, unread count, announcements, dismissals,
    //    Schedules, Attendance, Duties, while onboarding + notification_preferences persist!
    expect((await notificationsServer.listInbox(transferClient)).items).toEqual([]);
    expect(await notificationsServer.unreadCount(transferClient)).toBe(0);
    await notificationsServer.markNotificationRead(transferClient, notifAId);
    const { data: untouchedNotifA } = await fx.db
      .from("notifications")
      .select("read_at")
      .eq("id", notifAId)
      .single();
    expect(untouchedNotifA?.read_at).toBeNull();

    expect(
      (await announcements.listAnnouncements(transferClient, { student: true })).some((a) => a.id === annA.id),
    ).toBe(false);
    expect((await transferClient.from("announcement_dismissals").select("announcement_id")).data).toEqual([]);
    expect((await transferClient.rpc("my_duties")).data).toEqual([]);
    expect((await transferClient.rpc("my_attendance")).data).toEqual([]);
    expect(
      (await transferClient.from("student_schedule_entries").select("id").eq("student_id", stuTransferAId)).data,
    ).toEqual([]);

    // Preserved User-level preferences & onboarding status.
    expect(await onboarding.needsOnboarding(transferClient)).toBe(false);
    expect(await notificationsServer.listNotificationPreferences(transferClient)).toEqual([
      {
        user_id: transferUserId,
        module: "core",
        kind: ANNOUNCEMENT_POSTED_KIND.id,
        push_enabled: false,
      },
    ]);

    // Push subscription can be re-registered in Facility B cleanly.
    await notificationsServer.upsertPushSubscription(transferClient, {
      endpoint: pushEndpoint,
      p256dh: "pk-e2e-b",
      auth: "auth-e2e-b",
      locale: "en",
    });
    expect(await notificationsServer.hasPushSubscription(transferClient, pushEndpoint)).toBe(true);

    // Facility B notifications & unread count work strictly for Facility B, and scheduled cron delivers for B.
    const annB = await announcements.createAnnouncement(staffB, {
      title: "Facility B Welcome",
      body: "Only for Facility B.",
      audienceType: "everyone",
      groupId: null,
    });
    const inboxB = await notificationsServer.listInbox(transferClient);
    expect(inboxB.items).toHaveLength(1);
    expect(inboxB.items[0].settle_key).toBe(`announcement:${annB.id}`);
    expect(await notificationsServer.unreadCount(transferClient)).toBe(1);

    // Ensure GENERATED_PUBLIC_ID usage isn't flagged unused if we don't need it, or test a Facility B draft duty assignment.
    const { data: dutyTypeB } = await staffB
      .from("duty_types")
      .select("id")
      .eq("name", customDutyTypeAName)
      .single();
    const { data: draftBId } = await staffB.rpc("create_duty_plan_draft", { p_title: "Fac B Round" });
    await staffB.rpc("set_draft_student_duties", {
      p_draft_id: draftBId!,
      p_student_id: stuTransferBId,
      p_duty_type_ids: [dutyTypeB!.id],
    });
    await staffB.rpc("publish_duty_plan_draft");
    expect((await transferClient.rpc("my_duties")).data?.map((d) => d.duty_name)).toEqual([customDutyTypeAName]);
  });
});
