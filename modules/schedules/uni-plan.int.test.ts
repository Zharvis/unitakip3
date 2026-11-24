// The Uni plan module (modules/schedules/uni-plan.ts) through its interface, against the local stack, signed in
// as staff and as Student accounts, so RLS applies. Plan entry validation itself is covered by
// modules/schedules/plan-entry.test.ts; these cover what the module adds: the read's shape, what pauses it,
// the commands, when the plan last changed, and scoping.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as holiday from "@/modules/schedules/holiday";
import * as uniPlan from "@/modules/schedules/uni-plan";
import * as submissions from "@/modules/schedules/uni-plan-submission";

const fx = setupFixtures();

let staff: UserClient;
let holidayMode: boolean;

beforeAll(async () => {
  // Settings and Holiday periods are shared with other runs: adapt to Holiday mode, never change it.
  staff = await signIn(await fx.staff());
  holidayMode = (await holiday.at(staff)) !== null;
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

  test("has Holiday mode now and the Student's outside-paused switch", async () => {
    const paused = await fx.student({ outsidePaused: true });
    const running = await fx.student();

    const [p, r] = await Promise.all([uniPlan.of(staff, paused.id), uniPlan.of(staff, running.id)]);

    expect(p).toMatchObject({ holiday: await holiday.at(staff), outsidePaused: true });
    expect(r).toMatchObject({ outsidePaused: false });
    expect(r?.holiday !== null).toBe(holidayMode);
  });

  test("has the Student's Travel time in minutes, null when not set", async () => {
    const student = await fx.student();

    expect((await uniPlan.of(staff, student.id))?.travelMinutes).toBeNull();

    await uniPlan.setTravelTime(staff, student.id, 45);
    expect((await uniPlan.of(staff, student.id))?.travelMinutes).toBe(45);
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

describe("missing", () => {
  test("is the Students whose Uni plan is empty and not paused", async () => {
    const empty = await fx.student();
    const planned = await fx.student();
    await fx.uniEntry(planned.id, { weekday: 1, start: "09:00", end: "10:00" });
    const paused = await fx.student({ outsidePaused: true });

    const missing = await uniPlan.missing(staff);

    // In holiday mode every Uni plan is paused, so none is missing.
    expect(missing.has(empty.id)).toBe(!holidayMode);
    expect(missing.has(planned.id)).toBe(false);
    expect(missing.has(paused.id)).toBe(false);
  });
});

describe("commands", () => {
  const nine = { weekday: 1, start_time: "09:00", end_time: "10:00", title: null };

  test("add puts entries in the Student's Uni plan, checked, at most one per weekday", async () => {
    const student = await fx.student();

    await uniPlan.add(staff, student.id, [nine, { ...nine, weekday: 3, title: " Physics " }]);

    expect((await uniPlan.of(staff, student.id))?.entries).toMatchObject([nine, { ...nine, weekday: 3, title: "Physics" }]);
    await expect(uniPlan.add(staff, student.id, [{ ...nine, end_time: "08:00" }])).rejects.toMatchObject({
      key: "errors.endAfterStart",
    });
    await expect(uniPlan.add(staff, student.id, Array(8).fill(nine))).rejects.toMatchObject({
      key: "errors.tooManyEntries",
    });
  });

  test("update changes one entry, checked", async () => {
    const student = await fx.student();
    const entry = await fx.uniEntry(student.id, { weekday: 1, start: "09:00", end: "10:00" });

    await uniPlan.update(staff, entry.id, { ...nine, weekday: 2, title: "Algebra" });

    expect((await uniPlan.of(staff, student.id))?.entries).toEqual([{ ...nine, id: entry.id, weekday: 2, title: "Algebra" }]);
    await expect(uniPlan.update(staff, entry.id, { ...nine, weekday: 8 })).rejects.toMatchObject({
      key: "errors.pickWeekday",
    });
  });

  test("remove deletes one entry; clear deletes the whole Uni plan of one Student", async () => {
    const student = await fx.student();
    const other = await fx.student();
    const gone = await fx.uniEntry(student.id, { weekday: 1, start: "09:00", end: "10:00" });
    await fx.uniEntry(student.id, { weekday: 2, start: "09:00", end: "10:00" });
    await fx.uniEntry(other.id, { weekday: 1, start: "09:00", end: "10:00" });

    await uniPlan.remove(staff, gone.id);
    expect((await uniPlan.of(staff, student.id))?.entries).toMatchObject([{ weekday: 2 }]);

    await uniPlan.clear(staff, student.id);
    expect((await uniPlan.of(staff, student.id))?.entries).toEqual([]);
    expect((await uniPlan.of(staff, other.id))?.entries).toHaveLength(1);
  });

  test("setOutsidePaused switches the Student's pause", async () => {
    const student = await fx.student();

    await uniPlan.setOutsidePaused(staff, student.id, true);
    expect((await uniPlan.of(staff, student.id))?.outsidePaused).toBe(true);

    await uniPlan.setOutsidePaused(staff, student.id, false);
    expect((await uniPlan.of(staff, student.id))?.outsidePaused).toBe(false);
  });

  test("setTravelTime sets or clears the Student's Travel time, 1 to 180 whole minutes", async () => {
    const student = await fx.student();

    await uniPlan.setTravelTime(staff, student.id, 1);
    expect((await uniPlan.of(staff, student.id))?.travelMinutes).toBe(1);
    await uniPlan.setTravelTime(staff, student.id, 180);
    expect((await uniPlan.of(staff, student.id))?.travelMinutes).toBe(180);

    for (const bad of [0, 181, -5, 12.5, "30", Number.NaN]) {
      await expect(uniPlan.setTravelTime(staff, student.id, bad)).rejects.toMatchObject({
        key: "errors.invalidTravelTime",
      });
    }
    expect((await uniPlan.of(staff, student.id))?.travelMinutes).toBe(180);

    await uniPlan.setTravelTime(staff, student.id, null);
    expect((await uniPlan.of(staff, student.id))?.travelMinutes).toBeNull();
  });

  test("a Student account reads its own Travel time but can't change it", async () => {
    const student = await fx.student();
    await uniPlan.setTravelTime(staff, student.id, 30);
    const db = await signIn(await fx.studentAccount(student.id));

    expect((await uniPlan.of(db, student.id))?.travelMinutes).toBe(30);
    await uniPlan.setTravelTime(db, student.id, 90).catch(() => {});
    await uniPlan.setTravelTime(db, student.id, null).catch(() => {});

    expect((await uniPlan.of(staff, student.id))?.travelMinutes).toBe(30);
  });

  test("a Student account can't change its own Uni plan", async () => {
    const student = await fx.student();
    const entry = await fx.uniEntry(student.id, { weekday: 1, start: "09:00", end: "10:00" });
    const db = await signIn(await fx.studentAccount(student.id));

    await expect(uniPlan.add(db, student.id, [nine])).rejects.toMatchObject({ key: "errors.forbidden" });
    await uniPlan.update(db, entry.id, { ...nine, weekday: 2 }).catch(() => {});
    await uniPlan.remove(db, entry.id).catch(() => {});
    await uniPlan.clear(db, student.id).catch(() => {});
    await uniPlan.setOutsidePaused(db, student.id, true).catch(() => {});

    expect(await uniPlan.of(staff, student.id)).toMatchObject({
      entries: [{ id: entry.id, weekday: 1 }],
      outsidePaused: false,
    });
  });
});

describe("lastChanged", () => {
  const nine = { weekday: 1, start_time: "09:00", end_time: "10:00", title: null };

  /** The Student's last change, asserted to be set and later than `before`. */
  async function changedAfter(studentId: number, before: string | null): Promise<string> {
    const at = await uniPlan.lastChanged(staff, studentId);
    expect(at).not.toBeNull();
    if (before !== null) expect(Date.parse(at!)).toBeGreaterThan(Date.parse(before));
    return at!;
  }

  test("is null for a Uni plan that was never entered, and for a missing Student", async () => {
    const student = await fx.student();

    expect(await uniPlan.lastChanged(staff, student.id)).toBeNull();
    expect(await uniPlan.lastChanged(staff, 2 ** 52)).toBeNull();
  });

  test("moves with each add, edit and removal of an entry and with clearing the plan", async () => {
    const student = await fx.student();

    await uniPlan.add(staff, student.id, [nine, { ...nine, weekday: 2 }]);
    const added = await changedAfter(student.id, null);

    const [first] = (await uniPlan.of(staff, student.id))!.entries;
    await uniPlan.update(staff, first.id, { ...nine, title: "Algebra" });
    const edited = await changedAfter(student.id, added);

    await uniPlan.remove(staff, first.id);
    const removed = await changedAfter(student.id, edited);

    await uniPlan.clear(staff, student.id);
    await changedAfter(student.id, removed);
  });

  test("moves when a submission is confirmed, also one identical to the current plan, or empty", async () => {
    const student = await fx.student();
    await fx.uniEntry(student.id, { weekday: 1, start: "09:00", end: "10:00" });
    const account = await signIn(await fx.studentAccount(student.id));
    const before = await changedAfter(student.id, null);

    await submissions.confirm(staff, await submissions.submit(account, JSON.stringify([nine])));
    expect((await uniPlan.of(staff, student.id))?.entries).toMatchObject([nine]);
    const same = await changedAfter(student.id, before);

    // Confirming an empty submission over an empty plan deletes and inserts nothing, and still counts.
    await uniPlan.clear(staff, student.id);
    const cleared = await changedAfter(student.id, same);
    await submissions.confirm(staff, await submissions.submit(account, "[]"));
    await changedAfter(student.id, cleared);
  });

  test("doesn't move with a submission that is pending, withdrawn or rejected", async () => {
    const student = await fx.student();
    await fx.uniEntry(student.id, { weekday: 1, start: "09:00", end: "10:00" });
    const account = await signIn(await fx.studentAccount(student.id));
    const before = await changedAfter(student.id, null);

    await submissions.withdraw(account, await submissions.submit(account, JSON.stringify([nine])));
    await submissions.reject(staff, await submissions.submit(account, JSON.stringify([nine])), null);
    await submissions.submit(account, "[]");

    expect(await uniPlan.lastChanged(staff, student.id)).toBe(before);
  });

  test("doesn't move with Travel time or the outside-paused switch", async () => {
    const student = await fx.student();
    const never = await fx.student();
    await fx.uniEntry(student.id, { weekday: 1, start: "09:00", end: "10:00" });
    const before = await changedAfter(student.id, null);

    for (const id of [student.id, never.id]) {
      await uniPlan.setTravelTime(staff, id, 30);
      await uniPlan.setOutsidePaused(staff, id, true);
    }

    expect(await uniPlan.lastChanged(staff, student.id)).toBe(before);
    expect(await uniPlan.lastChanged(staff, never.id)).toBeNull();
  });

  test("lastChangedAll has every readable Student, null for never", async () => {
    const changed = await fx.student();
    const never = await fx.student();
    await fx.uniEntry(changed.id, { weekday: 1, start: "09:00", end: "10:00" });
    const at = await changedAfter(changed.id, null);

    const all = await uniPlan.lastChangedAll(staff);

    expect(all.get(changed.id)).toBe(at);
    expect(all.has(never.id)).toBe(true);
    expect(all.get(never.id)).toBeNull();
  });

  test("a Student account reads its own, and is refused another Student's", async () => {
    const own = await fx.student();
    const other = await fx.student();
    await fx.uniEntry(own.id, { weekday: 1, start: "09:00", end: "10:00" });
    await fx.uniEntry(other.id, { weekday: 1, start: "09:00", end: "10:00" });
    const at = await changedAfter(own.id, null);
    const db = await signIn(await fx.studentAccount(own.id));

    expect(await uniPlan.lastChanged(db, own.id)).toBe(at);
    await expect(uniPlan.lastChanged(db, other.id)).rejects.toMatchObject({ key: "errors.forbidden" });
    expect([...(await uniPlan.lastChangedAll(db))]).toEqual([[own.id, at]]);
  });

  test("a pending User is refused", async () => {
    const student = await fx.student();
    const pending = await signIn(await fx.pendingUser());

    await expect(uniPlan.lastChanged(pending, student.id)).rejects.toMatchObject({ key: "errors.forbidden" });
    await expect(uniPlan.lastChangedAll(pending)).rejects.toMatchObject({ key: "errors.forbidden" });
  });
});
