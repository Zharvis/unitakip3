// Schedules' tile on Home (its registry entry's hubSummary), against the local stack, signed in as
// staff, as a Student account and as a user without access. Staff see a facility-wide count, which
// other test runs on the shared stack also change, so those tests compare a before and an after
// read around their own fixtures instead of absolute numbers.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type TestUser, type UserClient } from "@/integration/fixtures";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { registry } from "@/modules/registry";
import * as submissions from "@/modules/schedules/uni-plan-submission";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const schedules = registry.find((e) => e.manifest.id === "schedules")!;

const viewer = (user: TestUser, role: User["role"], studentId: number | null = null): User => ({
  id: user.id,
  email: user.email,
  fullName: "Test",
  role,
  studentId,
  rollCallTaker: false,
});

let staff: UserClient;
let staffViewer: User;

beforeAll(async () => {
  const user = await fx.staff();
  staff = await signIn(user);
  staffViewer = viewer(user, "staff");
});

/** The number in the staff line ("12 at the Facility now"). */
const atFacility = (line: string) => Number(/^(\d+) at the Facility now/.exec(line)?.[1]);
/** The waiting submissions in the staff line, 0 when it names none. */
const waiting = (line: string) => Number(/(\d+) uni plan submissions? to review/.exec(line)?.[1] ?? 0);

describe("for staff", () => {
  test("says how many students are at the Facility now", async () => {
    const before = await schedules.hubSummary(staff, i18n, staffViewer);
    expect(before?.line).toMatch(/^\d+ at the Facility now/);

    // Paused outside the Facility: no Uni plan is needed, so the default Block places them there.
    await fx.student({ outsidePaused: true });
    const after = await schedules.hubSummary(staff, i18n, staffViewer);

    expect(atFacility(after!.line)).toBe(atFacility(before!.line) + 1);
  });

  test("has no attention tone while no submission waits, and counts them when some do", async () => {
    const before = await schedules.hubSummary(staff, i18n, staffViewer);
    if (waiting(before!.line) === 0) expect(before?.tone).toBeUndefined();

    const student = await fx.student();
    const account = await signIn(await fx.studentAccount(student.id));
    await submissions.submit(account, "[]");
    const after = await schedules.hubSummary(staff, i18n, staffViewer);

    expect(after?.tone).toBe("attention");
    expect(waiting(after!.line)).toBe(waiting(before!.line) + 1);
    // The waiting submissions are reached by the tile's Uni plans shortcut, so the summary adds no link.
    expect(after?.links).toBeUndefined();
  });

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

describe("for a Student account", () => {
  test("shows the current Block and until when", async () => {
    const student = await fx.student({ outsidePaused: true });
    const user = await fx.studentAccount(student.id);
    const hall = await fx.location("Hall");
    const minute = 60_000;
    const now = Math.floor(Date.now() / minute) * minute;
    const endsAt = new Date(now + 60 * minute).toISOString();
    await fx.exception(student.id, { startsAt: new Date(now - 60 * minute).toISOString(), endsAt, locationId: hall.id, title: "Exam" });

    const summary = await schedules.hubSummary(await signIn(user), i18n, viewer(user, "student", student.id));

    expect(summary).toEqual({ line: `Now: Exam until ${i18n.f.time(endsAt)}` });
  });

  test("shows the Facility, with no end, when nothing else applies", async () => {
    const student = await fx.student({ outsidePaused: true });
    const user = await fx.studentAccount(student.id);
    const facility = await fx.systemLocation("facility");

    const summary = await schedules.hubSummary(await signIn(user), i18n, viewer(user, "student", student.id));

    expect(summary).toEqual({ line: `Now: ${facility.name}` });
  });
});

test("is null for a user without access", async () => {
  const user = await fx.pendingUser();

  expect(await schedules.hubSummary(await signIn(user), i18n, viewer(user, "pending"))).toBeNull();
});
