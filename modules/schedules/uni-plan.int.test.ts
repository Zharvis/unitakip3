// The Uni plan module (modules/schedules/uni-plan.ts) through its interface, against the local stack, signed in
// as staff and as Student accounts, so RLS applies. Plan entry validation itself is covered by
// modules/schedules/plan-entry.test.ts; these cover what the module adds: the read's shape, what pauses it,
// the commands, when the plan last changed, scoping, and the
// Uni plan status reads (Needs attention, Out of date, filters and sorting).
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as holiday from "@/modules/schedules/holiday";
import * as uniPlan from "@/modules/schedules/uni-plan";
import * as submissions from "@/modules/schedules/uni-plan-submission";

const fx = setupFixtures();

let staff: UserClient;
let admin: UserClient;
let holidayMode: boolean;
let expectedFrom: string | null;

beforeAll(async () => {
  // Settings and Holiday periods are shared with other runs: adapt to Holiday mode, never change it.
  // "Uni plans expected from" is changed only to test Out of date, and put back after.
  [staff, admin] = await Promise.all([signIn(await fx.staff()), signIn(await fx.facilityAdmin())]);
  holidayMode = (await holiday.at(staff)) !== null;
  expectedFrom = (await fx.settings()).uni_plans_expected_from;
});

afterAll(async () => {
  await uniPlan.setExpectedFrom(admin, expectedFrom);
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

  test("updateEach changes several entries in one go, each keeping its weekday, or none of them", async () => {
    const student = await fx.student();
    const mon = await fx.uniEntry(student.id, { weekday: 1, start: "09:00", end: "10:00" });
    const tue = await fx.uniEntry(student.id, { weekday: 2, start: "09:00", end: "10:00" });
    const times = { start_time: nine.start_time, end_time: nine.end_time, title: nine.title };

    await uniPlan.updateEach(staff, [mon.id, tue.id], { ...times, end_time: "11:00", title: " Algebra " });
    expect((await uniPlan.of(staff, student.id))?.entries).toEqual([
      { ...nine, id: mon.id, weekday: 1, end_time: "11:00", title: "Algebra" },
      { ...nine, id: tue.id, weekday: 2, end_time: "11:00", title: "Algebra" },
    ]);
    await expect(uniPlan.updateEach(staff, [mon.id, tue.id], { ...times, end_time: "08:00" })).rejects.toMatchObject({
      key: "errors.endAfterStart",
    });
    await expect(uniPlan.updateEach(staff, [mon.id, 0], times)).rejects.toMatchObject({ key: "errors.invalidSelection" });
    expect((await uniPlan.of(staff, student.id))?.entries.map((e) => e.end_time)).toEqual(["11:00", "11:00"]);
  });

  test("remove deletes the given entries; clear deletes the whole Uni plan of one Student", async () => {
    const student = await fx.student();
    const other = await fx.student();
    const gone = await fx.uniEntry(student.id, { weekday: 1, start: "09:00", end: "10:00" });
    const alsoGone = await fx.uniEntry(student.id, { weekday: 3, start: "09:00", end: "10:00" });
    await fx.uniEntry(student.id, { weekday: 2, start: "09:00", end: "10:00" });
    await fx.uniEntry(other.id, { weekday: 1, start: "09:00", end: "10:00" });

    await expect(uniPlan.remove(staff, [gone.id, -1])).rejects.toMatchObject({ key: "errors.invalidSelection" });
    await uniPlan.remove(staff, [gone.id, alsoGone.id]);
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
    await uniPlan.remove(db, [entry.id]).catch(() => {});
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

    await uniPlan.remove(staff, [first.id]);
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

describe("statusAll", () => {
  const name = (first: string, last: string) => `${first} ${last}`;
  const compare = new Intl.Collator("en").compare;
  const all = { groupId: null, flag: null, sort: null, name, compare };

  test("flags No Uni plan for an empty plan unless the latest submission confirmed it empty", async () => {
    const never = await fx.student({ travelMinutes: 30 });
    const confirmedEmpty = await fx.student({ travelMinutes: 30 });
    const rejected = await fx.student({ travelMinutes: 30 });
    const planned = await fx.student({ travelMinutes: 30 });
    await fx.uniEntry(planned.id, { weekday: 1, start: "09:00", end: "10:00" });
    const confirming = await signIn(await fx.studentAccount(confirmedEmpty.id));
    await submissions.confirm(staff, await submissions.submit(confirming, "[]"));
    // A later rejected submission after a confirmed one: the latest is what counts.
    const rejecting = await signIn(await fx.studentAccount(rejected.id));
    await submissions.confirm(staff, await submissions.submit(rejecting, "[]"));
    await submissions.reject(staff, await submissions.submit(rejecting, "[]"), null);
    const group = await fx.group("Uni plans", [never.id, confirmedEmpty.id, rejected.id, planned.id]);

    const { rows } = await uniPlan.statusAll(staff, { ...all, groupId: group.id });
    const flagsOf = (id: number) => rows.find((r) => r.id === id)?.flags;

    expect(flagsOf(never.id)).toContain("noUniPlan");
    expect(flagsOf(confirmedEmpty.id)).not.toContain("noUniPlan");
    expect(flagsOf(rejected.id)).toContain("noUniPlan");
    expect(flagsOf(planned.id)).not.toContain("noUniPlan");
  });

  test("flags Out of date against Uni plans expected from, and nobody without one", async () => {
    const changed = await fx.student({ travelMinutes: 30 });
    await fx.uniEntry(changed.id, { weekday: 1, start: "09:00", end: "10:00" });
    const never = await fx.student({ travelMinutes: 30 });
    const group = await fx.group("Uni plans", [changed.id, never.id]);
    const read = () => uniPlan.statusAll(staff, { ...all, groupId: group.id });
    const flagsOf = (rows: uniPlan.UniPlanStatusRow[], id: number) => rows.find((r) => r.id === id)?.flags;

    // Changed today, before a day far ahead: out of date.
    await uniPlan.setExpectedFrom(admin, "2999-01-01");
    const ahead = await read();
    expect(ahead.expectedFrom).toBe("2999-01-01");
    expect(flagsOf(ahead.rows, changed.id)).toContain("outOfDate");
    expect(flagsOf(ahead.rows, never.id)).toContain("outOfDate");
    expect(ahead.counts.outOfDate).toBe(2);

    // Changed since a day long past: current; never changed is out of date all the same.
    await uniPlan.setExpectedFrom(admin, "2000-01-01");
    const past = await read();
    expect(flagsOf(past.rows, changed.id)).not.toContain("outOfDate");
    expect(flagsOf(past.rows, never.id)).toContain("outOfDate");

    await uniPlan.setExpectedFrom(admin, null);
    const none = await read();
    expect(none.expectedFrom).toBeNull();
    expect(none.counts.outOfDate).toBe(0);
  });

  test("narrows to the Group filter before counting, then the Needs attention filter narrows the rows only", async () => {
    await uniPlan.setExpectedFrom(admin, null);
    const ready = await fx.student({ firstName: "Ali", travelMinutes: 30 });
    await fx.uniEntry(ready.id, { weekday: 1, start: "09:00", end: "10:00" });
    await fx.uniEntry(ready.id, { weekday: 2, start: "09:00", end: "10:00" });
    const paused = await fx.student({ firstName: "Berk", outsidePaused: true });
    const inactive = await fx.student({ firstName: "Can", isActive: false });
    const outside = await fx.student({ firstName: "Deniz" });
    const club = await fx.club("Chess", [ready.id, paused.id, inactive.id, outside.id]);
    const group = await fx.group("Uni plans", [ready.id]);

    const inClub = await uniPlan.statusAll(staff, { ...all, groupId: club.id });

    // An inactive Student isn't listed or counted; a Club isn't the row's Group.
    expect(inClub.rows).toEqual([
      { id: ready.id, publicId: ready.public_id, name: name("Ali", ready.last_name), group: expect.objectContaining({ id: group.id, kind: "group" }), uniEntries: 2, lastChanged: expect.any(String), flags: [] },
      { id: paused.id, publicId: paused.public_id, name: name("Berk", paused.last_name), group: null, uniEntries: 0, lastChanged: null, flags: ["noUniPlan", "noTravelTime", "paused"] },
      { id: outside.id, publicId: outside.public_id, name: name("Deniz", outside.last_name), group: null, uniEntries: 0, lastChanged: null, flags: ["noUniPlan", "noTravelTime"] },
    ]);
    expect(inClub.counts).toEqual({ noUniPlan: 2, outOfDate: 0, noTravelTime: 2, paused: 1 });
    expect(inClub.total).toBeGreaterThanOrEqual(3);

    const pausedOnly = await uniPlan.statusAll(staff, { ...all, groupId: club.id, flag: "paused" });
    expect(pausedOnly.rows.map((r) => r.id)).toEqual([paused.id]);
    expect(pausedOnly.counts).toEqual(inClub.counts);

    const inGroup = await uniPlan.statusAll(staff, { ...all, groupId: group.id });
    expect(inGroup.rows.map((r) => r.id)).toEqual([ready.id]);
    expect(inGroup.counts).toEqual({ noUniPlan: 0, outOfDate: 0, noTravelTime: 0, paused: 0 });
  });

  test("sorts A–Z by name, or by last change with never the oldest and ties by name", async () => {
    const never = await fx.student({ firstName: "Zeynep" });
    const neverToo = await fx.student({ firstName: "Ali" });
    const first = await fx.student({ firstName: "Can" });
    await fx.uniEntry(first.id, { weekday: 1, start: "09:00", end: "10:00" });
    const second = await fx.student({ firstName: "Berk" });
    await fx.uniEntry(second.id, { weekday: 1, start: "09:00", end: "10:00" });
    const group = await fx.group("Uni plans", [never.id, neverToo.id, first.id, second.id]);
    const ids = async (sort: "asc" | "desc" | null) =>
      (await uniPlan.statusAll(staff, { ...all, groupId: group.id, sort })).rows.map((r) => r.id);

    expect(await ids(null)).toEqual([neverToo.id, second.id, first.id, never.id]);
    expect(await ids("asc")).toEqual([neverToo.id, never.id, first.id, second.id]);
    expect(await ids("desc")).toEqual([second.id, first.id, neverToo.id, never.id]);
  });
});

describe("withStatus", () => {
  const nine = { weekday: 1, start_time: "09:00", end_time: "10:00", title: null };

  test("asks for a Uni plan while it is empty and the latest submission wasn't confirmed", async () => {
    await uniPlan.setExpectedFrom(admin, null);
    const student = await fx.student();
    const db = await signIn(await fx.studentAccount(student.id));

    expect(await uniPlan.withStatus(db, student.id)).toMatchObject({ entries: [], latest: null, ask: "noUniPlan" });

    const id = await submissions.submit(db, "[]");
    expect(await uniPlan.withStatus(db, student.id)).toMatchObject({ latest: { id, status: "pending" }, ask: "noUniPlan" });

    // A confirmed empty submission means "no uni classes".
    await submissions.confirm(staff, id);
    expect(await uniPlan.withStatus(db, student.id)).toMatchObject({ latest: { id, status: "confirmed" }, ask: null });
  });

  test("asks for a new Uni plan while it is out of date, until one is pending", async () => {
    const student = await fx.student({ outsidePaused: true });
    await fx.uniEntry(student.id, { weekday: 1, start: "09:00", end: "10:00" });
    const db = await signIn(await fx.studentAccount(student.id));

    await uniPlan.setExpectedFrom(admin, "2000-01-01");
    expect(await uniPlan.withStatus(db, student.id)).toMatchObject({
      expectedFrom: "2000-01-01",
      lastChanged: expect.any(String),
      outOfDate: false,
      ask: null,
    });

    // Asked also while the plan is paused.
    await uniPlan.setExpectedFrom(admin, "2999-01-01");
    expect(await uniPlan.withStatus(db, student.id)).toMatchObject({ outOfDate: true, outsidePaused: true, ask: "outOfDate" });

    await submissions.submit(db, JSON.stringify([nine]));
    expect(await uniPlan.withStatus(db, student.id)).toMatchObject({ outOfDate: true, ask: null });
  });

  test("an inactive Student's plan is never out of date", async () => {
    await uniPlan.setExpectedFrom(admin, "2999-01-01");
    const student = await fx.student({ isActive: false });

    expect(await uniPlan.withStatus(staff, student.id)).toMatchObject({ lastChanged: null, outOfDate: false });
  });

  test("is the Uni plan as `of` reads it, and null for a missing Student or another Student's", async () => {
    const own = await fx.student();
    const other = await fx.student();
    await fx.uniEntry(own.id, { weekday: 1, start: "09:00", end: "10:00" });
    const db = await signIn(await fx.studentAccount(own.id));

    expect(await uniPlan.withStatus(db, own.id)).toMatchObject((await uniPlan.of(staff, own.id))!);
    expect(await uniPlan.withStatus(db, other.id)).toBeNull();
    expect(await uniPlan.withStatus(staff, 2 ** 52)).toBeNull();
  });
});

describe("submissions", () => {
  const nine = { weekday: 1, start_time: "09:00", end_time: "10:00", title: "Math" };
  const PUBLIC_ID = /^[0-9a-hjkmnp-tv-z]{6}$/;

  test("exposes valid public_ids in pendingQueue, historyFor, and forReview", async () => {
    const student = await fx.student({ firstName: "Ada" });
    const account = await signIn(await fx.studentAccount(student.id));

    const firstId = await submissions.submit(account, JSON.stringify([nine]));
    await submissions.confirm(staff, firstId);
    const secondId = await submissions.submit(account, "[]");

    const queued = (await submissions.pendingQueue(staff)).filter((s) => s.student_id === student.id);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      id: secondId,
      public_id: expect.stringMatching(PUBLIC_ID),
      student: { public_id: student.public_id },
    });

    const history = await submissions.historyFor(staff, student.id, { limit: 10 });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      id: firstId,
      publicId: expect.stringMatching(PUBLIC_ID),
      status: "confirmed",
    });

    const review = await submissions.forReview(staff, secondId);
    expect(review).toMatchObject({
      id: secondId,
      public_id: queued[0].public_id,
      student: { id: student.id, public_id: student.public_id },
    });
  });

  test("forReviewByPublicId resolves valid public_ids and returns null for malformed, missing, or unauthorized submissions", async () => {
    const own = await fx.student();
    const other = await fx.student();
    const [ownAccount, otherAccount, pendingUser] = await Promise.all([
      signIn(await fx.studentAccount(own.id)),
      signIn(await fx.studentAccount(other.id)),
      signIn(await fx.pendingUser()),
    ]);

    const subId = await submissions.submit(ownAccount, JSON.stringify([nine]));
    const byId = await submissions.forReview(staff, subId);
    expect(byId).not.toBeNull();
    const publicId = byId!.public_id;

    expect(await submissions.forReviewByPublicId(staff, publicId)).toMatchObject({
      id: subId,
      public_id: publicId,
      student: { id: own.id, public_id: own.public_id },
      submitted: [{ weekday: 1, start_time: "09:00", end_time: "10:00", title: "Math" }],
    });

    // Own student account can read its own submission by public_id; other accounts and pending users see null.
    expect(await submissions.forReviewByPublicId(ownAccount, publicId)).toMatchObject({ id: subId, public_id: publicId });
    expect(await submissions.forReviewByPublicId(otherAccount, publicId)).toBeNull();
    expect(await submissions.forReviewByPublicId(pendingUser, publicId)).toBeNull();

    // Missing valid-format public_id and malformed/uppercase/legacy numeric strings return null.
    for (const bad of ["zzzzzz", String(subId), publicId.toUpperCase(), "i12345", "abc12", ""]) {
      expect(await submissions.forReviewByPublicId(staff, bad), bad).toBeNull();
    }
  });

  test("historyFor returns withdrawnAt for manual, replacement, and access-loss withdrawals, and null for confirmed/rejected", async () => {
    const student = await fx.student({ firstName: "Wera" });
    const account = await signIn(await fx.studentAccount(student.id));

    const replacedId = await submissions.submit(account, JSON.stringify([nine]));
    const manualId = await submissions.submit(account, "[]");
    await submissions.withdraw(account, manualId);

    const confirmedId = await submissions.submit(account, JSON.stringify([nine]));
    await submissions.confirm(staff, confirmedId);

    const rejectedId = await submissions.submit(account, "[]");
    await submissions.reject(staff, rejectedId, "No");

    const accessLossId = await submissions.submit(account, JSON.stringify([nine]));
    await staff.from("students").update({ is_active: false }).eq("id", student.id).throwOnError();

    const history = await submissions.historyFor(staff, student.id, { limit: 10 });
    const byId = new Map(history.map((item) => [item.id, item]));

    for (const id of [replacedId, manualId, accessLossId]) {
      expect(byId.get(id)?.status).toBe("withdrawn");
      expect(byId.get(id)?.withdrawnAt).toEqual(expect.any(String));
      expect(Number.isNaN(Date.parse(byId.get(id)!.withdrawnAt!))).toBe(false);
    }
    expect(byId.get(confirmedId)).toMatchObject({ status: "confirmed", withdrawnAt: null });
    expect(byId.get(rejectedId)).toMatchObject({ status: "rejected", withdrawnAt: null });
  });
});
