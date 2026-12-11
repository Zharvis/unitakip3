// Attendance's tile on Home and its count in the navigation (its registry entry's hubSummary and
// guideCounts), against the local stack. Staff see the open Roll calls with a link into each, or,
// when none is open, the latest saved one with its counts per mark; a Student account or a user
// without access gets null, which hides the tile. Roll calls here start under this file's own
// titles; the tests run in order, the one with none open first. The database is shared and may
// hold other open Roll calls (left by an aborted run, or made by hand): the "none open" tests then
// skip, and the others count relative to what was there.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type TestUser, type UserClient } from "@/integration/fixtures";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { registry } from "@/modules/registry";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const attendance = registry.find((e) => e.manifest.id === "attendance")!;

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

const NEW = { label: "New roll call", href: "/attendance/new" };

/** Starts a Roll call under a new title of this file for `n` new students; returns it and them. */
async function startRollCall(name: string, n: number) {
  const title = await fx.rollCallTitle(name);
  const students = await Promise.all(Array.from({ length: n }, () => fx.student()));
  const { id, publicId } = await rollCalls.start(staff, i18n.t, {
    titleId: title.id,
    scope: { kind: "selection" },
    studentIds: students.map((s) => s.id),
  });
  return { id, publicId, title: title.name, students };
}

const openCount = async (client: UserClient) => (await attendance.guideCounts!(client, i18n))["/attendance"]?.n ?? 0;

describe("for staff", () => {
  test("with none open: the latest saved Roll call, its title and counts per mark, and a link to start one", async (ctx) => {
    if ((await openCount(staff)) > 0) ctx.skip("another Roll call is open in this database");
    const marks = await fx.seededMarks();
    const { id, title, students } = await startRollCall("Morning roll call", 4);
    await rollCalls.setMark(staff, id, students[0].id, marks.present.id);
    await rollCalls.setMark(staff, id, students[1].id, marks.present.id);
    await rollCalls.setMark(staff, id, students[2].id, marks.absent.id);
    await rollCalls.save(staff, id);

    const summary = await attendance.hubSummary(staff, i18n, staffViewer);

    expect(summary?.line).toMatch(new RegExp(`^${title} saved .+: Present 2, Absent 1, 1 unmarked$`));
    expect(summary?.tone).toBeUndefined();
    expect(summary?.links).toEqual([NEW]);
  });

  test("the guide shows no count while none is open", async (ctx) => {
    if ((await openCount(staff)) > 0) ctx.skip("another Roll call is open in this database");
    expect(await attendance.guideCounts!(staff, i18n)).toEqual({});
  });

  test("with open ones: how many, a link into each, newest first, then one to start another", async () => {
    const before = await openCount(staff);
    const first = await startRollCall("Evening roll call", 1);
    const second = await startRollCall("Lunch roll call", 1);

    const summary = await attendance.hubSummary(staff, i18n, staffViewer);

    expect(summary?.line).toBe(`${before + 2} roll calls open`);
    expect(summary?.tone).toBeUndefined();
    expect(summary?.links).toHaveLength(before + 3);
    expect(summary?.links?.slice(0, 2).map((l) => l.href)).toEqual([`/attendance/${second.publicId}`, `/attendance/${first.publicId}`]);
    expect(summary?.links?.[0].label).toMatch(new RegExp(`^Continue ${second.title} \\(.+\\)$`));
    expect(summary?.links?.at(-1)).toEqual(NEW);
  });

  test("the guide counts the open Roll calls, and the count goes when they are saved", async () => {
    const before = await openCount(staff);
    const { id } = await startRollCall("Night roll call", 1);

    const counts = await attendance.guideCounts!(staff, i18n);
    const n = before + 1;
    expect(counts["/attendance"]).toEqual({ n, label: n === 1 ? "1 roll call open" : `${n} roll calls open` });

    await rollCalls.save(staff, id);
    expect(await openCount(staff)).toBe(before);
  });

  test("an untitled open Roll call uses a fallback label instead of null", async () => {
    const student = await fx.student();
    const { publicId } = await rollCalls.start(staff, i18n.t, { titleId: null, scope: { kind: "everyone" }, studentIds: [student.id] });

    const summary = await attendance.hubSummary(staff, i18n, staffViewer);

    const link = summary?.links?.find((l) => l.href === `/attendance/${publicId}`);
    expect(link?.label).toMatch(/^Continue Untitled roll call \(.+\)$/);
  });
});

describe("a Student account", () => {
  test("gets no tile and no guide count", async () => {
    await startRollCall("Seen by staff only", 1);
    const student = await fx.student();
    const user = await fx.studentAccount(student.id);
    const client = await signIn(user);

    expect(await attendance.hubSummary(client, i18n, viewer(user, "student", student.id))).toBeNull();
    expect(await attendance.guideCounts!(client, i18n)).toEqual({});
  });
});

test("is null for a user without access", async () => {
  const user = await fx.pendingUser();

  expect(await attendance.hubSummary(await signIn(user), i18n, viewer(user, "pending"))).toBeNull();
});
