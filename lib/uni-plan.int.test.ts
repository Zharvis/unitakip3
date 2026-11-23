// The Uni plan module (lib/uni-plan.ts) through its interface, against the local stack, signed in
// as staff and as Student accounts, so RLS applies. Plan entry validation itself is covered by
// lib/plan-entry.test.ts; these cover what the module adds: the read's shape, the pause reason,
// the commands and scoping.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as uniPlan from "@/lib/uni-plan";

const fx = setupFixtures();

let staff: UserClient;
let holidayMode: boolean;

beforeAll(async () => {
  // Settings are shared with other runs: adapt to holiday mode, never change it.
  holidayMode = (await fx.settings()).holiday_mode;
  staff = await signIn(await fx.staff());
});

describe("of", () => {
  test("is the Student's entries in weekday and time order, with times as HH:mm, at the Uni location", async () => {
    const student = await fx.student();
    const later = await fx.uniEntry(student.id, { weekday: 2, start: "09:00", end: "10:00" });
    const earlier = await fx.uniEntry(student.id, { weekday: 1, start: "14:00", end: "16:00", title: "Algebra" });
    const uni = await fx.systemLocation("uni");

    const plan = await uniPlan.of(staff, student.id);

    expect(plan?.entries).toEqual([
      { id: earlier.id, weekday: 1, start_time: "14:00", end_time: "16:00", title: "Algebra" },
      { id: later.id, weekday: 2, start_time: "09:00", end_time: "10:00", title: null },
    ]);
    expect(plan?.location).toMatchObject({ id: uni.id, name: uni.name, color: uni.color });
  });

  test("an empty Uni plan has no entries", async () => {
    const student = await fx.student();

    expect((await uniPlan.of(staff, student.id))?.entries).toEqual([]);
  });

  test("a missing Student is null", async () => {
    expect(await uniPlan.of(staff, 2 ** 52)).toBeNull();
  });

  test("is paused by holiday mode first, then by the Student's outside-paused switch", async () => {
    const paused = await fx.student({ outsidePaused: true });
    const running = await fx.student();

    const [p, r] = await Promise.all([uniPlan.of(staff, paused.id), uniPlan.of(staff, running.id)]);

    expect(p).toMatchObject({ paused: holidayMode ? "holiday" : "outside", outsidePaused: true });
    expect(r).toMatchObject({ paused: holidayMode ? "holiday" : null, outsidePaused: false });
  });

  test("a Student account reads its own Uni plan, and null for another Student", async () => {
    const own = await fx.student();
    const other = await fx.student();
    await fx.uniEntry(own.id, { weekday: 1, start: "09:00", end: "10:00" });
    await fx.uniEntry(other.id, { weekday: 1, start: "09:00", end: "10:00" });
    const db = await signIn(await fx.studentAccount(own.id));

    expect((await uniPlan.of(db, own.id))?.entries).toHaveLength(1);
    expect(await uniPlan.of(db, other.id)).toBeNull();
  });
});
