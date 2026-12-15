// What Schedules offers staff Home and the navigation (its registry entry's attention and
// guideCounts), against the local stack. The count is facility-wide, which other test runs on the
// shared stack also change, so the tests compare against what is there instead of absolute numbers.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { registry } from "@/modules/registry";
import * as submissions from "@/modules/schedules/uni-plan-submission";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const schedules = registry.find((e) => e.manifest.id === "schedules")!;

let staff: UserClient;

beforeAll(async () => {
  const user = await fx.staff();
  staff = await signIn(user);
});

describe("for staff", () => {
  test("puts the count of waiting submissions on the Uni plans section, and on no other", async () => {
    const student = await fx.student();
    const account = await signIn(await fx.studentAccount(student.id));
    await submissions.submit(account, "[]");

    const counts = await schedules.guideCounts!(staff, i18n);

    expect(Object.keys(counts)).toEqual(["/submissions"]);
    expect(counts["/submissions"].n).toBeGreaterThanOrEqual(1);
    expect(counts["/submissions"].label).toBe(i18n.t("nav.pendingSubmissions", { count: counts["/submissions"].n }));
  });

  test("lists a waiting submission in the review queue with its Student, to link to their page", async () => {
    const student = await fx.student();
    const account = await signIn(await fx.studentAccount(student.id));
    await submissions.submit(account, "[]");

    const queued = (await submissions.pendingQueue(staff)).filter((s) => s.student_id === student.id);

    expect(queued).toHaveLength(1);
    expect(queued[0].entryCount).toBe(0);
  });
});

describe("needs attention", () => {
  test("counts the waiting Uni plan submissions, with a link to Uni plans", async () => {
    const student = await fx.student();
    const account = await signIn(await fx.studentAccount(student.id));
    await submissions.submit(account, "[]");

    const [item] = await schedules.attention!(staff, i18n);

    expect(item).toMatchObject({ id: "waitingSubmissions", href: "/submissions" });
    expect(item.count).toBeGreaterThanOrEqual(1);
    expect(item.label).toBe(i18n.t("nav.pendingSubmissions", { count: item.count }));
  });
});
