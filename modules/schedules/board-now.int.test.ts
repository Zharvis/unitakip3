// The board at a moment (`boardSnapshot`, modules/schedules/board-now.ts), as the Live board and
// staff Home's board-now part read it, against the local stack as staff: who should be where at the
// instant and where they go next, the Group filter's choices, whether Holiday mode is in effect and
// the day for the card previews.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localToDate } from "@/lib/time";
import { boardSnapshot } from "@/modules/schedules/board-now";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

// A Monday far from any Holiday period the other suites make.
const at = (hhmm: string) => localToDate(`2026-11-16T${hhmm}`);

let staff: UserClient;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
});

const snapshot = (instant: Date) => boardSnapshot(staff, i18n.t, instant);

describe("boardSnapshot", () => {
  test("places each active Student in the room their Group entry puts them in now, with the Group filter's choices", async () => {
    const student = await fx.student({ firstName: "Ada" });
    const hall = await fx.location("Hall");
    const group = await fx.group("Football", [student.id]);
    await fx.groupEntry(group.id, { weekday: 1, locationId: hall.id, start: "10:00", end: "12:00" });

    const data = await snapshot(at("10:30"));

    expect(data.students.find((s) => s.id === student.id)).toMatchObject({
      name: expect.stringContaining("Ada"),
      locationId: hall.id,
      groupIds: [group.id],
    });
    expect(data.locations.map((l) => l.id)).toContain(hall.id);
    expect(data.groups.map((g) => g.id)).toContain(group.id);
  });

  test("is Holiday mode off outside a Holiday period, and on inside one", async () => {
    expect((await snapshot(at("10:30"))).holidayMode).toBeFalsy();
    await fx.holidayPeriod("2099-03-02", "2099-03-06");
    expect((await snapshot(new Date("2099-03-03T12:00:00+01:00"))).holidayMode).toBeTruthy();
  });

  test("reads the board at the given instant: where each Student is, where they go next, and their day", async () => {
    const student = await fx.student({ firstName: "Grace" });
    const lab = await fx.location("Lab");
    const group = await fx.group("Chess", [student.id]);
    await fx.groupEntry(group.id, { weekday: 1, locationId: lab.id, start: "10:00", end: "12:00" });

    const during = await snapshot(at("10:30"));
    expect(during.instant).toBe(at("10:30").toISOString());
    const row = during.students.find((s) => s.id === student.id);
    expect(row).toMatchObject({ locationId: lab.id, byDefault: false });
    expect(row?.next).toMatchObject({ startsAt: at("12:00").toISOString() });
    expect((await during.days)?.[student.id]).toEqual(
      expect.arrayContaining([expect.objectContaining({ locationId: lab.id, startsAt: at("10:00").toISOString(), endsAt: at("12:00").toISOString() })]),
    );

    const after = await snapshot(at("13:00"));
    expect(after.students.find((s) => s.id === student.id)?.locationId).not.toBe(lab.id);
  });
});
