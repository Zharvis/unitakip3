// The board-now part of staff Home (modules/schedules/board-now.ts), read against the local stack
// as staff: who should be where at the request's moment, and whether Holiday mode is in effect.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import type { StaffHomeContext } from "@/lib/staff-home";
import { localToDate } from "@/lib/time";
import { boardNow } from "@/modules/schedules/board-now";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

// A Monday far from any Holiday period the other suites make.
const at = (hhmm: string) => localToDate(`2026-11-16T${hhmm}`);

let staff: UserClient;
let viewer: User;

beforeAll(async () => {
  const user = await fx.staff();
  staff = await signIn(user);
  viewer = { id: user.id, email: user.email, fullName: "Test", role: "staff", studentId: null, rollCallTaker: false };
});

const ctx = (now: Date): StaffHomeContext => ({ supabase: staff, i18n, viewer, now });

describe("boardNow", () => {
  test("places each active Student in the room their Group entry puts them in now, with the Group filter's choices", async () => {
    const student = await fx.student({ firstName: "Ada" });
    const hall = await fx.location("Hall");
    const group = await fx.group("Football", [student.id]);
    await fx.groupEntry(group.id, { weekday: 1, locationId: hall.id, start: "10:00", end: "12:00" });

    const data = await boardNow(ctx(at("10:30")));

    expect(data.students.find((s) => s.id === student.id)).toMatchObject({
      name: expect.stringContaining("Ada"),
      locationId: hall.id,
      groupIds: [group.id],
    });
    expect(data.locations.map((l) => l.id)).toContain(hall.id);
    expect(data.groups.map((g) => g.id)).toContain(group.id);
  });

  test("is Holiday mode off outside a Holiday period, and on inside one", async () => {
    expect((await boardNow(ctx(at("10:30")))).holidayMode).toBeFalsy();
    await fx.holidayPeriod("2099-03-02", "2099-03-06");
    expect((await boardNow(ctx(new Date("2099-03-03T12:00:00+01:00")))).holidayMode).toBeTruthy();
  });
});
