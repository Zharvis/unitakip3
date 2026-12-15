// Attendance's open Roll calls on staff Home's needs-attention row and in the navigation (its
// registry entry's attention), against the local stack. Roll calls here start under this
// file's own titles. The database is shared and may hold other open Roll calls (left by an
// aborted run, or made by hand): the "none open" tests then skip, and the others count relative
// to what was there.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { registry } from "@/modules/registry";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const attendance = registry.find((e) => e.manifest.id === "attendance")!;

let staff: UserClient;

beforeAll(async () => {
  const user = await fx.staff();
  staff = await signIn(user);
});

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

const openCount = async (client: UserClient) => (await attendance.attention!(client, i18n))[0]?.count ?? 0;

describe("for staff", () => {
  test("offers nothing while none is open", async (ctx) => {
    if ((await openCount(staff)) > 0) ctx.skip("another Roll call is open in this database");
    expect(await attendance.attention!(staff, i18n)).toEqual([]);
  });

  test("names the open Roll calls with their count and a link to Roll calls, and the count goes when they are saved", async () => {
    const before = await openCount(staff);
    const { id } = await startRollCall("Attention roll call", 1);
    const n = before + 1;

    expect(await attendance.attention!(staff, i18n)).toEqual([
      { id: "openRollCalls", label: n === 1 ? "1 roll call open" : `${n} roll calls open`, href: "/attendance", count: n },
    ]);

    await rollCalls.save(staff, id);
    expect(await openCount(staff)).toBe(before);
  });
});

describe("a Student account", () => {
  test("gets nothing", async () => {
    await startRollCall("Seen by staff only", 1);
    const student = await fx.student();
    const user = await fx.studentAccount(student.id);
    const client = await signIn(user);

    expect(await attendance.attention!(client, i18n)).toEqual([]);
  });
});
