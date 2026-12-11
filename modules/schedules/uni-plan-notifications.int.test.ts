// End-to-end Schedules Uni plan submission -> review -> Notification inbox flow against local
// Supabase, real locale messages, and the real Module registry. It drives the commands alone, as
// the Server Actions do: each command sends its own Notification (push is covered by the Core
// send suite, lib/notification-sender.int.test.ts).
import { describe, expect, test } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { listInbox, unreadCount } from "@/lib/notifications-server";
import en from "@/locales/en/messages.json";
import { notifications } from "@/modules/registry";
import * as submissions from "@/modules/schedules/uni-plan-submission";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const sampleEntries = JSON.stringify([{ weekday: 1, start_time: "09:00", end_time: "11:00", title: "Algebra" }]);

describe("Schedules Uni plan submission Notifications", () => {
  test("submitting notifies all Staff with a name snapshot, and confirming settles Staff and notifies the Student", async () => {
    const staff1 = await fx.staff();
    const staff2 = await fx.staff();
    const student = await fx.student({ firstName: "Ada", lastName: "Lovelace" });
    const studentUser = await fx.studentAccount(student.id);

    const s1Client = await signIn(staff1);
    const s2Client = await signIn(staff2);
    const studentClient = await signIn(studentUser);

    const subId = await submissions.submit(studentClient, sampleEntries);

    // Both Staff members see the unread waiting Notification opening the Student page on its Schedules tab.
    const s1Inbox = await listInbox(s1Client, { filter: "unread" });
    const waiting = s1Inbox.items.find(
      (item) =>
        item.module === "schedules" &&
        item.kind === "uni_plan_submission_waiting" &&
        item.link === `/students/${student.public_id}?tab=schedules`,
    );
    expect(waiting).toBeDefined();
    expect(waiting?.settle_key).toBe(`uni-plan-submission:${subId}`);

    const s2Inbox = await listInbox(s2Client, { filter: "unread" });
    expect(s2Inbox.items.some((item) => item.settle_key === `uni-plan-submission:${subId}`)).toBe(true);

    // Renaming the Student does not alter the stored name snapshot rendered in the inbox.
    await fx.db.from("students").update({ first_name: "Augusta", last_name: "King" }).eq("id", student.id);
    const renderedWaiting = notifications.formatInbox(waiting!, i18n);
    expect(renderedWaiting.body).toContain("Ada Lovelace");

    // Staff 1 confirms -> DB trigger settles Staff 1 & Staff 2; Student gets confirmed Notification.
    await submissions.confirm(s1Client, subId);

    const s1After = await listInbox(s1Client, { filter: "all" });
    const s1Settled = s1After.items.find((item) => item.id === waiting!.id);
    expect(s1Settled?.settled_at).not.toBeNull();
    expect(s1Settled?.read_at).toBeNull();

    const s2Unread = await listInbox(s2Client, { filter: "unread" });
    expect(s2Unread.items.some((item) => item.settle_key === `uni-plan-submission:${subId}`)).toBe(false);

    const studentInbox = await listInbox(studentClient, { filter: "unread" });
    expect(studentInbox.items).toHaveLength(1);
    expect(studentInbox.items[0]).toMatchObject({
      module: "schedules",
      kind: "uni_plan_submission_confirmed",
      link: "/me/week/uni-plan",
    });
    expect(await unreadCount(studentClient)).toBe(1);
  });

  test("rejecting settles the Staff waiting Notification and notifies the Student with hasReason, never the reason text", async () => {
    const staff = await fx.staff();
    const student = await fx.student({ firstName: "Grace", lastName: "Hopper" });
    const studentUser = await fx.studentAccount(student.id);

    const staffClient = await signIn(staff);
    const studentClient = await signIn(studentUser);

    // Rejection with a reason
    const sub1 = await submissions.submit(studentClient, sampleEntries);

    const secretReason = "Missing Thursday compiler lab";
    await submissions.reject(staffClient, sub1, secretReason);

    const staffUnreadAfter1 = await listInbox(staffClient, { filter: "unread" });
    expect(staffUnreadAfter1.items.some((item) => item.settle_key === `uni-plan-submission:${sub1}`)).toBe(false);

    // Rejection without a reason (blank)
    const sub2 = await submissions.submit(studentClient, sampleEntries);
    await submissions.reject(staffClient, sub2, "   ");

    const studentInbox = await listInbox(studentClient, { filter: "unread" });
    expect(studentInbox.items).toHaveLength(2);
    const [withoutReasonRow, withReasonRow] = studentInbox.items;
    expect(withReasonRow).toMatchObject({
      module: "schedules",
      kind: "uni_plan_submission_rejected",
      link: "/me/week/uni-plan",
      params: { hasReason: true },
    });
    expect(withoutReasonRow).toMatchObject({
      module: "schedules",
      kind: "uni_plan_submission_rejected",
      link: "/me/week/uni-plan",
      params: { hasReason: false },
    });

    const withReasonCopy = notifications.formatInbox(withReasonRow, i18n);
    const withoutReasonCopy = notifications.formatInbox(withoutReasonRow, i18n);
    expect(withReasonCopy.body).not.toBe(withoutReasonCopy.body);
    expect(withReasonCopy.body).not.toContain(secretReason);
    // The stored params carry only whether a reason was given, never its text.
    expect(JSON.stringify(withReasonRow.params)).not.toContain(secretReason);
  });

  test("replacing and manually withdrawing settle the old Staff waiting Notification automatically", async () => {
    const staff = await fx.staff();
    const student = await fx.student({ firstName: "Alan", lastName: "Turing" });
    const studentUser = await fx.studentAccount(student.id);

    const staffClient = await signIn(staff);
    const studentClient = await signIn(studentUser);

    const firstId = await submissions.submit(studentClient, sampleEntries);

    // Replacing settles firstId; submitting secondId sends a new waiting Notification.
    const secondId = await submissions.submit(studentClient, "[]");

    const unreadAfterReplace = await listInbox(staffClient, { filter: "unread" });
    expect(unreadAfterReplace.items.some((i) => i.settle_key === `uni-plan-submission:${firstId}`)).toBe(false);
    expect(unreadAfterReplace.items.some((i) => i.settle_key === `uni-plan-submission:${secondId}`)).toBe(true);

    // Manually withdrawing settles secondId too.
    await submissions.withdraw(studentClient, secondId);
    const unreadAfterWithdraw = await listInbox(staffClient, { filter: "unread" });
    expect(unreadAfterWithdraw.items.some((i) => i.settle_key === `uni-plan-submission:${secondId}`)).toBe(false);
  });
});
