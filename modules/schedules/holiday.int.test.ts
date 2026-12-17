// The Holiday module (modules/schedules/holiday.ts) through its interface, against the local stack, signed in
// as admin, staff and a Student account, so RLS applies. The rule itself (edges at facility
// midnight, the board's answers) is covered by supabase/tests/schedules/holiday_periods*.test.sql; these
// cover what the module adds: the read's shape, the commands and who may run them.
//
// Holiday periods are shared with every other run, so these use days in 2099, far from today.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as holiday from "@/modules/schedules/holiday";
import * as uniPlan from "@/modules/schedules/uni-plan";

const fx = setupFixtures();

let admin: UserClient;
let staff: UserClient;
let manual: boolean;

beforeAll(async () => {
  [admin, staff] = await Promise.all([signIn(await fx.facilityAdmin()), signIn(await fx.staff())]);
  manual = (await fx.settings()).holiday_mode;
});

/**
 * A wall-clock time at UTC+1, e.g. "2099-03-02T12:00": facility time in winter, an hour earlier
 * than facility time in summer. Every instant below is well inside its day either way, except
 * the edge in early March (winter time).
 */
const berlin = (local: string) => new Date(`${local}:00+01:00`);

/** A form as the Settings page sends it. */
function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

describe("at", () => {
  test("names the period an instant falls in and whether the switch is on, and is the switch (or nothing) outside it", async () => {
    const period = await fx.holidayPeriod("2099-03-02", "2099-03-06", "Spring break");

    expect(await holiday.at(staff, berlin("2099-03-04T12:00"))).toEqual({
      period: { id: period.id, name: "Spring break", firstDay: "2099-03-02", lastDay: "2099-03-06" },
      manual,
    });
    expect(await holiday.at(staff, berlin("2099-03-07T00:00"))).toEqual(manual ? { period: null, manual: true } : null);
  });

  test("a Student account reads it too", async () => {
    const period = await fx.holidayPeriod("2099-04-06", "2099-04-06");
    const student = await fx.student();
    const db = await signIn(await fx.studentAccount(student.id));

    expect(await holiday.at(db, berlin("2099-04-06T09:00"))).toMatchObject({ period: { id: period.id, name: null } });
  });
});

describe("uniPlan.missing", () => {
  test("lists no Student while a period pauses every plan at the given instant", async () => {
    await fx.holidayPeriod("2099-05-04", "2099-05-08");
    const empty = await fx.student();

    expect((await uniPlan.missing(staff, berlin("2099-05-05T10:00"))).has(empty.id)).toBe(false);
    expect((await uniPlan.missing(staff, berlin("2099-05-11T10:00"))).has(empty.id)).toBe(!manual);
  });
});

describe("commands", () => {
  test("an admin adds, edits and deletes a period", async () => {
    await holiday.add(admin, form({ first_day: "2099-06-01", last_day: "2099-06-03", name: "June" }));
    const added = (await holiday.list(admin)).find((p) => p.name === "June" && p.firstDay === "2099-06-01");
    expect(added).toMatchObject({ lastDay: "2099-06-03" });

    await holiday.update(admin, added!.id, form({ first_day: "2099-06-01", last_day: "2099-06-05", name: "" }));
    expect((await holiday.list(staff)).find((p) => p.id === added!.id)).toEqual({
      id: added!.id,
      firstDay: "2099-06-01",
      lastDay: "2099-06-05",
      name: null,
    });

    await holiday.remove(admin, added!.id);
    expect((await holiday.list(staff)).some((p) => p.id === added!.id)).toBe(false);
  });

  test("a period that ends before it starts is rejected", async () => {
    await expect(holiday.add(admin, form({ first_day: "2099-07-05", last_day: "2099-07-04" }))).rejects.toMatchObject({
      key: "errors.holidayPeriodOrder",
    });
  });

  test("staff can't add a period", async () => {
    await expect(holiday.add(staff, form({ first_day: "2099-08-01", last_day: "2099-08-02" }))).rejects.toMatchObject({
      key: "errors.forbidden",
    });
  });
});
