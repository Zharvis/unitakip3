// Attendance's open Roll calls on staff Home's needs-attention row and in the navigation (its
// registry entry's attention), against the local stack. This file has a Facility of its own
// and every Roll call a test starts is deleted after it, so each test begins with none open.
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { registry } from "@/modules/registry";
import * as rollCalls from "@/modules/attendance/roll-calls";
import * as workingOn from "@/modules/attendance/working-on";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const attendance = registry.find((e) => e.manifest.id === "attendance")!;

let staff: UserClient;

beforeAll(async () => {
  const user = await fx.staff();
  staff = await signIn(user);
});

const started: number[] = [];
afterEach(async () => {
  await fx.db.from("roll_calls").delete().in("id", started.splice(0)).throwOnError();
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
  started.push(id);
  return { id, publicId, title: title.name, students };
}

describe("for staff", () => {
  test("offers nothing while none is open", async () => {
    expect(await attendance.attention!(staff, i18n)).toEqual([]);
  });

  test("names the open Roll calls with their count and a link to Roll calls, and the count goes when they are saved", async () => {
    const first = await startRollCall("Attention roll call", 1);
    const second = await startRollCall("Attention roll call", 1);
    const item = (label: string, count: number) => ({ id: "openRollCalls", label, href: "/attendance", count });

    expect(await attendance.attention!(staff, i18n)).toEqual([item("2 roll calls open", 2)]);

    await rollCalls.save(staff, first.id);
    expect(await attendance.attention!(staff, i18n)).toEqual([item("1 roll call open", 1)]);

    await rollCalls.save(staff, second.id);
    expect(await attendance.attention!(staff, i18n)).toEqual([]);
  });

  test("names who else is Working on an open Roll call, never the viewer", async () => {
    const { id } = await startRollCall("Attention working on", 1);
    const colleagueUser = await fx.staff();
    await fx.db.from("profiles").update({ full_name: "Cem Colleague" }).eq("id", colleagueUser.id).throwOnError();
    const colleague = await signIn(colleagueUser);
    await Promise.all([workingOn.record(colleague, id), workingOn.record(staff, id)]);

    const [item] = await attendance.attention!(staff, i18n);
    expect(item.label).toMatch(/ · Working on it: .*Cem Colleague/);
    expect((await attendance.attention!(colleague, i18n))[0].label).not.toContain("Cem Colleague");

    await rollCalls.save(staff, id);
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
