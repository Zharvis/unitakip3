import { createClient } from "@supabase/supabase-js";
import { describe, expect, inject, it } from "vitest";
import type { Database } from "@/lib/database.types";
import { setupFixtures, signIn } from "@/integration/fixtures";
import {
  listInbox,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  sendNotification,
  settleNotifications,
  unreadCount,
  unreadCountResponse,
  type PushKindMeta,
} from "@/lib/notifications-server";

const fx = setupFixtures();

const TEST_KIND_META: PushKindMeta = {
  pushEnabled: false,
  pushTitle: "inbox.title",
  pushBody: "inbox.unknownNotification",
};

describe("Core Notifications server API and inbox", () => {
  it("resolves all six audiences, skips users without access, and honours excludeUserId", async () => {
    const staff1 = await fx.staff();
    const staff2 = await fx.staff();
    const pending = await fx.pendingUser();
    const ada = await fx.student({ firstName: "Ada" });
    const grace = await fx.student({ firstName: "Grace" });
    const alan = await fx.student({ firstName: "Alan" });
    const adaUser = await fx.studentAccount(ada.id);
    const graceUser = await fx.studentAccount(grace.id);
    const alanUser = await fx.studentAccount(alan.id);
    await fx.db.from("students").update({ is_active: false }).eq("id", alan.id);

    const group = await fx.group("NotifGroup", [ada.id, alan.id]);
    const club = await fx.club("NotifClub", [ada.id, grace.id, alan.id]);

    // 1. user audience
    const userSent = await sendNotification(
      {
        module: "core",
        kind: "direct",
        kindMeta: TEST_KIND_META,
        audience: { type: "user", userId: staff1.id },
        link: "/home",
        params: { note: "hi" },
      },
      { supabase: fx.db },
    );
    expect(userSent.map((r) => r.user_id)).toEqual([staff1.id]);

    const skippedPending = await sendNotification(
      {
        module: "core",
        kind: "direct",
        kindMeta: TEST_KIND_META,
        audience: { type: "user", userId: pending.id },
        link: "/home",
      },
      { supabase: fx.db },
    );
    expect(skippedPending).toEqual([]);

    // 2. all_staff audience with excludeUserId
    const staffSent = await sendNotification(
      {
        module: "core",
        kind: "broadcast",
        kindMeta: TEST_KIND_META,
        audience: { type: "all_staff" },
        excludeUserId: staff1.id,
        link: "/home",
      },
      { supabase: fx.db },
    );
    const staffRecipients = new Set(staffSent.map((r) => r.user_id));
    expect(staffRecipients.has(staff2.id)).toBe(true);
    expect(staffRecipients.has(staff1.id)).toBe(false);
    expect(staffRecipients.has(pending.id)).toBe(false);
    expect(staffRecipients.has(adaUser.id)).toBe(false);

    // 3. student audience
    const activeStudentSent = await sendNotification(
      {
        module: "core",
        kind: "decision",
        kindMeta: TEST_KIND_META,
        audience: { type: "student", studentId: ada.id },
        link: "/me",
      },
      { supabase: fx.db },
    );
    expect(activeStudentSent.map((r) => r.user_id)).toEqual([adaUser.id]);

    const inactiveStudentSent = await sendNotification(
      {
        module: "core",
        kind: "decision",
        kindMeta: TEST_KIND_META,
        audience: { type: "student", studentId: alan.id },
        link: "/me",
      },
      { supabase: fx.db },
    );
    expect(inactiveStudentSent).toEqual([]);

    // 4. group audience (Group and Club)
    const groupSent = await sendNotification(
      {
        module: "core",
        kind: "group_msg",
        kindMeta: TEST_KIND_META,
        audience: { type: "group", groupId: group.id },
        link: "/me",
      },
      { supabase: fx.db },
    );
    expect(groupSent.map((r) => r.user_id)).toEqual([adaUser.id]);

    const clubSent = await sendNotification(
      {
        module: "core",
        kind: "club_msg",
        kindMeta: TEST_KIND_META,
        audience: { type: "group", groupId: club.id },
        excludeUserId: adaUser.id,
        link: "/me",
      },
      { supabase: fx.db },
    );
    expect(clubSent.map((r) => r.user_id)).toEqual([graceUser.id]);

    // 5. all_students audience with excludeUserId
    const allStudentsSent = await sendNotification(
      {
        module: "core",
        kind: "students_broadcast",
        kindMeta: TEST_KIND_META,
        audience: { type: "all_students" },
        excludeUserId: adaUser.id,
        link: "/me/inbox",
      },
      { supabase: fx.db },
    );
    const allStudentRecipients = new Set(allStudentsSent.map((r) => r.user_id));
    expect(allStudentRecipients.has(graceUser.id)).toBe(true);
    expect(allStudentRecipients.has(adaUser.id)).toBe(false);
    expect(allStudentRecipients.has(alanUser.id)).toBe(false);
    expect(allStudentRecipients.has(staff1.id)).toBe(false);
    expect(allStudentRecipients.has(pending.id)).toBe(false);

    // 6. everyone audience with excludeUserId
    const everyoneSent = await sendNotification(
      {
        module: "core",
        kind: "everyone_broadcast",
        kindMeta: TEST_KIND_META,
        audience: { type: "everyone" },
        excludeUserId: staff1.id,
        link: "/inbox",
      },
      { supabase: fx.db },
    );
    const everyoneRecipients = new Set(everyoneSent.map((r) => r.user_id));
    expect(everyoneRecipients.has(staff2.id)).toBe(true);
    expect(everyoneRecipients.has(adaUser.id)).toBe(true);
    expect(everyoneRecipients.has(graceUser.id)).toBe(true);
    expect(everyoneRecipients.has(staff1.id)).toBe(false);
    expect(everyoneRecipients.has(alanUser.id)).toBe(false);
    expect(everyoneRecipients.has(pending.id)).toBe(false);

    // Waiting-room user (inactive student) sees 0 items through RLS
    const alanClient = await signIn(alanUser);
    expect(await unreadCount(alanClient)).toBe(0);
    expect((await listInbox(alanClient, { filter: "all" })).items).toEqual([]);
  });

  it("supports inbox filtering, read/unread toggling, mark all read, and settling", async () => {
    const staff1 = await fx.staff();
    const staff2 = await fx.staff();
    const s1Client = await signIn(staff1);
    const s2Client = await signIn(staff2);

    const [first] = await sendNotification(
      {
        module: "schedules",
        kind: "sub_waiting",
        kindMeta: TEST_KIND_META,
        audience: { type: "user", userId: staff1.id },
        link: "/submissions/10",
        settleKey: "sub:10",
      },
      { supabase: fx.db },
    );
    await sendNotification(
      {
        module: "schedules",
        kind: "sub_waiting",
        kindMeta: TEST_KIND_META,
        audience: { type: "user", userId: staff2.id },
        link: "/submissions/10",
        settleKey: "sub:10",
      },
      { supabase: fx.db },
    );
    const [second] = await sendNotification(
      {
        module: "core",
        kind: "note",
        kindMeta: TEST_KIND_META,
        audience: { type: "user", userId: staff1.id },
        link: "/home",
      },
      { supabase: fx.db },
    );

    expect(await unreadCount(s1Client)).toBe(2);
    expect(await unreadCount(s2Client)).toBe(1);

    // Newest first
    const allPage = await listInbox(s1Client, { filter: "all" });
    expect(allPage.items.map((i) => i.id)).toEqual([second.id, first.id]);
    expect(allPage.hasNext).toBe(false);

    // Mark second read, then back to unread
    await markNotificationRead(s1Client, second.id);
    expect(await unreadCount(s1Client)).toBe(1);
    expect((await listInbox(s1Client, { filter: "unread" })).items.map((i) => i.id)).toEqual([first.id]);

    await markNotificationUnread(s1Client, second.id);
    expect(await unreadCount(s1Client)).toBe(2);

    // Settle sub:10 across both staff members
    const settledCount = await settleNotifications("schedules", "sub:10", { supabase: fx.db });
    expect(settledCount).toBe(2);
    expect(await unreadCount(s1Client)).toBe(1);
    expect(await unreadCount(s2Client)).toBe(0);

    // Settled item disappears from Unread, stays in All with settled_at set and read_at null
    expect((await listInbox(s1Client, { filter: "unread" })).items.map((i) => i.id)).toEqual([second.id]);
    const settledRow = (await listInbox(s1Client, { filter: "all" })).items.find((i) => i.id === first.id);
    expect(settledRow?.settled_at).not.toBeNull();
    expect(settledRow?.read_at).toBeNull();

    // Settled item cannot be reopened as unread
    await markNotificationUnread(s1Client, first.id);
    expect(await unreadCount(s1Client)).toBe(1);

    // Mark all as read clears remaining unsettled unread items
    await markAllNotificationsRead(s1Client);
    expect(await unreadCount(s1Client)).toBe(0);
    expect((await listInbox(s1Client, { filter: "unread" })).items).toEqual([]);
  });

  it("pages inbox 25 items at a time, newest first", async () => {
    const staff = await fx.staff();
    const client = await signIn(staff);

    const ids: number[] = [];
    for (let i = 0; i < 26; i++) {
      const [row] = await sendNotification(
        {
          module: "core",
          kind: "page_test",
          kindMeta: TEST_KIND_META,
          audience: { type: "user", userId: staff.id },
          link: `/home?n=${i}`,
          params: { n: i },
        },
        { supabase: fx.db },
      );
      ids.push(row.id);
    }

    const page1 = await listInbox(client, { filter: "all", page: 1 });
    expect(page1.items).toHaveLength(25);
    expect(page1.hasNext).toBe(true);
    expect(page1.items[0].id).toBe(ids[25]);
    expect(page1.items[24].id).toBe(ids[1]);

    const page2 = await listInbox(client, { filter: "all", page: 2 });
    expect(page2.items).toHaveLength(1);
    expect(page2.hasNext).toBe(false);
    expect(page2.items[0].id).toBe(ids[0]);
  });

  it("enforces access control and returns accurate unread counts for GET /api/notifications/unread-count", async () => {
    const { url, publishableKey } = inject("supabase");
    const anon = createClient<Database>(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Unauthenticated caller -> 401
    const anonRes = await unreadCountResponse(anon);
    expect(anonRes.status).toBe(401);
    expect(anonRes.headers.get("cache-control")).toBe("no-store");

    // 2. Pending user -> 403
    const pending = await fx.pendingUser();
    const pendingRes = await unreadCountResponse(await signIn(pending));
    expect(pendingRes.status).toBe(403);
    expect(pendingRes.headers.get("cache-control")).toBe("no-store");

    // 3. Unlinked student-role user -> 403
    const unlinked = await fx.pendingUser();
    await fx.db.from("profiles").update({ role: "student", student_id: null }).eq("id", unlinked.id);
    const unlinkedRes = await unreadCountResponse(await signIn(unlinked));
    expect(unlinkedRes.status).toBe(403);
    expect(unlinkedRes.headers.get("cache-control")).toBe("no-store");

    // 4. Inactive student's Student account -> 403
    const inactiveStudent = await fx.student({ firstName: "Inactive" });
    const inactiveUser = await fx.studentAccount(inactiveStudent.id);
    await fx.db.from("students").update({ is_active: false }).eq("id", inactiveStudent.id);
    const inactiveRes = await unreadCountResponse(await signIn(inactiveUser));
    expect(inactiveRes.status).toBe(403);
    expect(inactiveRes.headers.get("cache-control")).toBe("no-store");

    // 5. Active Staff member -> 200 with accurate unread count (excluding read and settled)
    const staff = await fx.staff();
    const staffClient = await signIn(staff);
    const [sUnread] = await sendNotification(
      { module: "core", kind: "k", kindMeta: TEST_KIND_META, audience: { type: "user", userId: staff.id }, link: "/home" },
      { supabase: fx.db },
    );
    const [sRead] = await sendNotification(
      { module: "core", kind: "k", kindMeta: TEST_KIND_META, audience: { type: "user", userId: staff.id }, link: "/home" },
      { supabase: fx.db },
    );
    await sendNotification(
      {
        module: "core",
        kind: "k",
        kindMeta: TEST_KIND_META,
        audience: { type: "user", userId: staff.id },
        link: "/home",
        settleKey: `api-staff:${staff.id}`,
      },
      { supabase: fx.db },
    );
    expect(sUnread.id).toBeGreaterThan(0);
    await markNotificationRead(staffClient, sRead.id);
    await settleNotifications("core", `api-staff:${staff.id}`, { supabase: fx.db });

    const staffRes = await unreadCountResponse(staffClient);
    expect(staffRes.status).toBe(200);
    expect(staffRes.headers.get("cache-control")).toBe("no-store");
    expect(await staffRes.json()).toEqual({ count: 1 });

    // 6. Active Student account -> 200 with accurate unread count (excluding read and settled)
    const activeStudent = await fx.student({ firstName: "Active" });
    const studentUser = await fx.studentAccount(activeStudent.id);
    const studentClient = await signIn(studentUser);
    await sendNotification(
      { module: "core", kind: "k", kindMeta: TEST_KIND_META, audience: { type: "student", studentId: activeStudent.id }, link: "/me" },
      { supabase: fx.db },
    );
    const [stRead] = await sendNotification(
      { module: "core", kind: "k", kindMeta: TEST_KIND_META, audience: { type: "student", studentId: activeStudent.id }, link: "/me" },
      { supabase: fx.db },
    );
    await sendNotification(
      {
        module: "core",
        kind: "k",
        kindMeta: TEST_KIND_META,
        audience: { type: "student", studentId: activeStudent.id },
        link: "/me",
        settleKey: `api-student:${activeStudent.id}`,
      },
      { supabase: fx.db },
    );
    await markNotificationRead(studentClient, stRead.id);
    await settleNotifications("core", `api-student:${activeStudent.id}`, { supabase: fx.db });

    const studentRes = await unreadCountResponse(studentClient);
    expect(studentRes.status).toBe(200);
    expect(studentRes.headers.get("cache-control")).toBe("no-store");
    expect(await studentRes.json()).toEqual({ count: 1 });
  });
});
