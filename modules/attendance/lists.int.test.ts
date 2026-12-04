// Attendance's managed lists (Roll call titles and marks) through its data layer, against the
// local stack, signed in as an admin and as staff. The stack is shared, so tests compare the
// entries they created, never whole lists.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueMarkCode, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { readHistory } from "@/lib/history-server";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as lists from "@/modules/attendance/lists";
import { type Levels } from "@/modules/attendance/rate";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { history } from "@/modules/registry";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const made = { titles: [] as number[], marks: [] as number[] };

let admin: UserClient;
let adminId: string;
let staff: UserClient;

beforeAll(async () => {
  const adminUser = await fx.admin();
  adminId = adminUser.id;
  [admin, staff] = await Promise.all([signIn(adminUser), fx.staff().then(signIn)]);
});

afterAll(async () => {
  await fx.db.from("roll_call_titles").delete().in("id", made.titles);
  await fx.db.from("roll_call_marks").delete().in("id", made.marks);
});

async function newTitle(name = "Evening roll call") {
  const id = await lists.addTitle(admin, uniqueName(name));
  made.titles.push(id);
  return id;
}

async function newMark(name = "Late", color = "#7c3aed", code = uniqueMarkCode()) {
  const id = await lists.addMark(admin, { name: uniqueName(name), color, code });
  made.marks.push(id);
  return id;
}

/** The error key a call fails with. */
async function failure(call: Promise<unknown>) {
  const error = await call.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(UserError);
  return (error as UserError).key;
}

/** A mark's code, as staff read it. */
const code = async (id: number) => (await lists.marks(staff)).find((m) => m.id === id)!.code;

/** A one-letter Latin code no mark has. */
async function freeLatinCode() {
  const taken = new Set((await lists.marks(staff)).map((m) => m.code));
  return [..."bcdfghijklmnoqrstuvwxyz"].find((c) => !taken.has(c))!;
}

const ids = <T extends { id: number }>(list: T[], only: number[]) => list.map((e) => e.id).filter((id) => only.includes(id));

describe("Roll call titles", () => {
  test("an admin adds titles at the end of the list, and staff read them", async () => {
    const first = await newTitle();
    const second = await newTitle("Fire drill");

    const titles = await lists.titles(staff);

    expect(ids(titles, [first, second])).toEqual([first, second]);
    expect(titles.at(-1)?.id).toBe(second);
  });

  test("an admin renames and reorders a title", async () => {
    const [a, b] = [await newTitle(), await newTitle()];
    const name = uniqueName("Night check");

    await lists.renameTitle(admin, a, name);
    await lists.moveTitle(admin, b, true);

    const titles = await lists.titles(staff);
    expect(ids(titles, [a, b])).toEqual([b, a]);
    expect(titles.find((t) => t.id === a)?.name).toBe(name);
  });

  test("a retired title stays in the list but leaves the pickers, and can come back", async () => {
    const id = await newTitle();

    await lists.retireTitle(admin, id, true);
    const retired = await lists.titles(staff);
    expect(retired.find((t) => t.id === id)?.retiredAt).not.toBeNull();
    expect(lists.active(retired).map((t) => t.id)).not.toContain(id);

    await lists.retireTitle(admin, id, false);
    expect(lists.active(await lists.titles(staff)).map((t) => t.id)).toContain(id);
  });

  test("an admin deletes an unused title", async () => {
    const id = await newTitle();

    await lists.deleteTitle(admin, id);

    expect((await lists.titles(staff)).map((t) => t.id)).not.toContain(id);
  });

  test("a blank or taken name is refused", async () => {
    const id = await newTitle();
    const [taken] = (await lists.titles(staff)).filter((t) => t.id === id);

    expect(await failure(lists.addTitle(admin, "   "))).toBe("errors.nameRequired");
    expect(await failure(lists.addTitle(admin, taken.name))).toBe("attendance.errors.titleTaken");
  });

  test("staff can't change titles", async () => {
    const id = await newTitle();

    expect(await failure(lists.addTitle(staff, uniqueName("Sneaky")))).toBe("errors.forbidden");
    expect(await failure(lists.renameTitle(staff, id, uniqueName("Sneaky")))).toBe("errors.invalidSelection");
  });
});

describe("Roll call marks", () => {
  test("start with present, absent and excused", async () => {
    const keys = (await lists.marks(staff)).map((m) => m.key).filter(Boolean);

    expect(keys).toEqual(expect.arrayContaining(["present", "absent", "excused"]));
  });

  test("the seeded marks have the codes p, a and e", async () => {
    const codes = Object.fromEntries((await lists.marks(staff)).filter((m) => m.key).map((m) => [m.key, m.code]));

    expect(codes).toEqual({ present: "p", absent: "a", excused: "e" });
  });

  test("an admin adds, renames and recolours a mark", async () => {
    const id = await newMark();
    const name = uniqueName("Sick");

    await lists.updateMark(admin, id, { name, color: "#0891b2", code: await code(id) });

    expect((await lists.marks(staff)).find((m) => m.id === id)).toMatchObject({ name, color: "#0891b2", key: null });
  });

  test("an admin retires, brings back and deletes an added mark", async () => {
    const id = await newMark();

    await lists.retireMark(admin, id, true);
    expect(lists.active(await lists.marks(staff)).map((m) => m.id)).not.toContain(id);
    await lists.retireMark(admin, id, false);
    expect(lists.active(await lists.marks(staff)).map((m) => m.id)).toContain(id);
    await lists.deleteMark(admin, id);
    expect((await lists.marks(staff)).map((m) => m.id)).not.toContain(id);
  });

  test("the seeded marks can't be deleted or retired", async () => {
    const present = (await lists.marks(staff)).find((m) => m.key === "present")!;

    expect(await failure(lists.deleteMark(admin, present.id))).toBe("attendance.errors.seededMark");
    expect(await failure(lists.retireMark(admin, present.id, true))).toBe("attendance.errors.seededMark");
  });

  test("present and absent stay first and second whatever is moved", async () => {
    const id = await newMark();
    const keyed = (await lists.marks(staff)).filter((m) => m.key);
    const present = keyed.find((m) => m.key === "present")!.id;
    const absent = keyed.find((m) => m.key === "absent")!.id;

    // A new mark goes at the end, after present and absent.
    expect((await lists.marks(staff)).at(-1)!.id).toBe(id);

    // Moving it up as far as it goes, and moving present and absent, leaves them first and second.
    for (let i = (await lists.marks(staff)).length; i > 0; i--) await lists.moveMark(admin, id, true);
    await lists.moveMark(admin, present, false);
    await lists.moveMark(admin, absent, true);
    await lists.moveMark(admin, absent, false);

    expect((await lists.marks(staff)).slice(0, 3).map((m) => m.id)).toEqual([present, absent, id]);
  });

  test("an invalid colour is refused", async () => {
    expect(await failure(lists.addMark(admin, { name: uniqueName("Odd"), color: "red", code: uniqueMarkCode() }))).toBe(
      "attendance.errors.invalidColour",
    );
  });

  test("an added mark has the code it was given, trimmed and lowercased", async () => {
    const id = await newMark();
    const free = await freeLatinCode();

    await lists.updateMark(admin, id, { name: uniqueName("Uni"), color: "#7c3aed", code: ` ${free.toUpperCase()} ` });

    expect(await code(id)).toBe(free);
  });

  test("a code is required and is 1–2 letters or digits", async () => {
    const id = await newMark();
    const mark = { name: uniqueName("Odd"), color: "#7c3aed" };

    for (const bad of ["", "   ", "abc", "a b", "a-", "!"]) {
      expect(await failure(lists.addMark(admin, { ...mark, code: bad }))).toBe("attendance.errors.codeInvalid");
      expect(await failure(lists.updateMark(admin, id, { ...mark, code: bad }))).toBe("attendance.errors.codeInvalid");
    }
  });

  test("a code another mark has, a retired one included, is refused", async () => {
    const retired = await newMark();
    await lists.retireMark(admin, retired, true);
    const id = await newMark();
    const taken = await code(retired);
    const twin = () => ({ name: uniqueName("Twin"), color: "#7c3aed" });

    expect(await failure(lists.addMark(admin, { ...twin(), code: taken }))).toBe("attendance.errors.codeTaken");
    expect(await failure(lists.updateMark(admin, id, { ...twin(), code: taken }))).toBe("attendance.errors.codeTaken");
    expect(await failure(lists.addMark(admin, { ...twin(), code: "P" }))).toBe("attendance.errors.codeTaken");
  });

  test("an admin changes a seeded mark's code; staff can't change codes", async () => {
    const excused = (await lists.marks(staff)).find((m) => m.key === "excused")!;
    const mark = { name: excused.name, color: excused.color };
    const free = uniqueMarkCode();

    expect(await failure(lists.updateMark(staff, excused.id, { ...mark, code: free }))).toBe("errors.invalidSelection");
    expect(await failure(lists.addMark(staff, { name: uniqueName("Sneaky"), color: "#7c3aed", code: uniqueMarkCode() }))).toBe(
      "errors.forbidden",
    );
    try {
      await lists.updateMark(admin, excused.id, { ...mark, code: free });
      expect(await code(excused.id)).toBe(free);
    } finally {
      await lists.updateMark(admin, excused.id, { ...mark, code: "e" });
    }
  });
});

describe("Mark weights", () => {
  const weight = async (id: number) => (await lists.weightedMarks(staff)).find((m) => m.id === id)!.weight;
  const keyed = async (key: lists.MarkKey) => (await lists.weightedMarks(staff)).find((m) => m.key === key)!;

  test("present counts 100%, absent 0%, and excused starts Not counted", async () => {
    expect((await keyed("present")).weight).toBe(100);
    expect((await keyed("absent")).weight).toBe(0);
    expect((await keyed("excused")).weight).toBeNull();
  });

  test("a new mark starts Not counted", async () => {
    expect(await weight(await newMark())).toBeNull();
  });

  test("an admin weighs a mark in 5% steps, 0% included, and makes it Not counted again", async () => {
    const id = await newMark();

    await lists.setMarkWeight(admin, id, 75);
    expect(await weight(id)).toBe(75);
    await lists.setMarkWeight(admin, id, 0);
    expect(await weight(id)).toBe(0);
    await lists.setMarkWeight(admin, id, null);
    expect(await weight(id)).toBeNull();
  });

  test("a weight off the 5% steps or outside 0–100 is refused", async () => {
    const id = await newMark();

    for (const bad of [-5, 3, 72, 105, 50.5, Number.NaN]) {
      expect(await failure(lists.setMarkWeight(admin, id, bad))).toBe("attendance.errors.weightInvalid");
    }
    expect(await weight(id)).toBeNull();
  });

  test("the database refuses an off-step weight written past the data layer", async () => {
    const id = await newMark();

    const { error } = await admin.from("roll_call_marks").update({ weight: 72 }).eq("id", id);

    expect(error?.code).toBe("23514");
    expect(await weight(id)).toBeNull();
  });

  test("present and absent keep their weights", async () => {
    const [present, absent] = [await keyed("present"), await keyed("absent")];

    expect(await failure(lists.setMarkWeight(admin, present.id, 90))).toBe("attendance.errors.weightFixed");
    expect(await failure(lists.setMarkWeight(admin, present.id, null))).toBe("attendance.errors.weightFixed");
    expect(await failure(lists.setMarkWeight(admin, absent.id, 5))).toBe("attendance.errors.weightFixed");
    expect(await weight(present.id)).toBe(100);
    expect(await weight(absent.id)).toBe(0);
  });

  test("a weight change shows in History, with who made it", async () => {
    const id = await newMark();
    await lists.setMarkWeight(admin, id, 75);

    const page = await readHistory(staff, history, createI18n(localeSettings("en"), en), { module: "attendance", kind: "rollCallLists" });
    const change = page.items.find((item) => item.table === "roll_call_marks" && item.rowId === id && item.action === "update");

    expect(change?.actorId).toBe(adminId);
    expect(change?.changedAt).toBeTruthy();
    expect(change?.changes.map(({ label, before, after }) => [label, before, after])).toEqual([["Weight", "not counted", "75%"]]);
  });

  test("a Roll call taker reads the marks but never their weights; staff do", async () => {
    const taker = await signIn(await fx.rollCallTaker((await fx.student()).id));

    const present = (await lists.marks(taker)).find((m) => m.key === "present")!;
    expect(present).not.toHaveProperty("weight");
    expect((await taker.from("roll_call_marks").select("id, weight")).error?.code).toBe("42501");
    expect((await taker.rpc("roll_call_mark_weights")).data).toEqual([]);
    expect((await keyed("present")).weight).toBe(100);
  });

  test("only admins change weights: staff and Student accounts are refused", async () => {
    const id = await newMark();
    const student = await signIn(await fx.studentAccount((await fx.student()).id));

    expect(await failure(lists.setMarkWeight(staff, id, 50))).toBe("errors.invalidSelection");
    expect(await failure(lists.setMarkWeight(student, id, 50))).toBe("errors.invalidSelection");
    expect(await weight(id)).toBeNull();
  });
});

describe("Rate band levels", () => {
  // The levels are one row shared with every other run: put back whatever was there.
  let before: Levels;
  beforeAll(async () => {
    before = await lists.rateLevels(staff);
  });
  afterAll(async () => {
    await fx.db.from("attendance_settings").update({ yellow_from: before.lower, green_from: before.upper }).eq("id", 1);
  });

  test("start at 75% (yellow from) and 90% (green from)", async () => {
    // Every run puts the levels back, so they are still what the database started with.
    expect(before).toEqual({ lower: 75, upper: 90 });
  });

  test("an admin sets both levels in 5% steps, and staff read them", async () => {
    await lists.setRateLevels(admin, { lower: 60, upper: 80 });
    expect(await lists.rateLevels(staff)).toEqual({ lower: 60, upper: 80 });
    await lists.setRateLevels(admin, { lower: 0, upper: 100 });
    expect(await lists.rateLevels(staff)).toEqual({ lower: 0, upper: 100 });
  });

  test("levels off the 5% steps, outside 0–100, or with the lower not below the upper are refused", async () => {
    await lists.setRateLevels(admin, { lower: 70, upper: 85 });

    for (const bad of [
      { lower: 72, upper: 90 },
      { lower: 75, upper: 91 },
      { lower: -5, upper: 90 },
      { lower: 75, upper: 105 },
      { lower: 80, upper: 80 },
      { lower: 90, upper: 75 },
      { lower: Number.NaN, upper: 90 },
    ]) {
      expect(await failure(lists.setRateLevels(admin, bad))).toBe("attendance.errors.levelsInvalid");
    }
    expect(await lists.rateLevels(staff)).toEqual({ lower: 70, upper: 85 });
  });

  test("the database refuses invalid levels written past the data layer", async () => {
    for (const bad of [{ yellow_from: 72 }, { green_from: 105 }, { yellow_from: 90, green_from: 90 }, { yellow_from: 95, green_from: 90 }]) {
      const { error } = await admin.from("attendance_settings").update(bad).eq("id", 1);
      expect(error?.code).toBe("23514");
    }
  });

  test("only admins change them: staff, Student accounts and Roll call takers are refused, and Student accounts can't read them", async () => {
    await lists.setRateLevels(admin, { lower: 65, upper: 85 });
    const student = await fx.student();
    const [account, taker] = await Promise.all([
      fx.studentAccount(student.id).then(signIn),
      fx.student().then((s) => fx.rollCallTaker(s.id)).then(signIn),
    ]);

    for (const user of [staff, account, taker]) {
      expect(await failure(lists.setRateLevels(user, { lower: 50, upper: 60 }))).toBe("errors.forbidden");
    }
    for (const user of [account, taker]) {
      const { data } = await user.from("attendance_settings").select("yellow_from");
      expect(data ?? []).toEqual([]);
    }
    expect(await lists.rateLevels(staff)).toEqual({ lower: 65, upper: 85 });
  });

  test("a level change shows in History, with who made it", async () => {
    await lists.setRateLevels(admin, { lower: 75, upper: 90 });
    await lists.setRateLevels(admin, { lower: 70, upper: 95 });

    const page = await readHistory(staff, history, createI18n(localeSettings("en"), en), { module: "attendance", kind: "attendanceSettings" });
    const change = page.items.find((item) => item.table === "attendance_settings" && item.action === "update" && item.actorId === adminId);

    expect(change?.changedAt).toBeTruthy();
    expect(change?.changes.map(({ label, before, after }) => [label, before, after])).toEqual([
      ["Yellow from", "75%", "70%"],
      ["Green from", "90%", "95%"],
    ]);
  });
});

describe("which entries Roll calls use", () => {
  test("a title or mark is used once a Roll call has it, and then can only be retired", async () => {
    const { t } = createI18n(localeSettings("en"), en);
    const [usedTitle, freeTitle] = await Promise.all([fx.rollCallTitle(), fx.rollCallTitle()]);
    const [usedMark, freeMark] = await Promise.all([fx.rollCallMark(), fx.rollCallMark()]);
    const student = await fx.student();
    const rollCall = await rollCalls.start(admin, t, { titleId: usedTitle.id, scope: { kind: "selection" }, studentIds: [student.id] });
    await rollCalls.setMark(admin, rollCall, student.id, usedMark.id);

    expect(await lists.usedTitles(admin, [usedTitle.id, freeTitle.id])).toEqual(new Set([usedTitle.id]));
    expect(await lists.usedMarks(admin, [usedMark.id, freeMark.id])).toEqual(new Set([usedMark.id]));
    expect(await failure(lists.deleteTitle(admin, usedTitle.id))).toBe("attendance.errors.inUse");
    expect(await failure(lists.deleteMark(admin, usedMark.id))).toBe("attendance.errors.inUse");
    await lists.retireTitle(admin, usedTitle.id, true);
    await lists.retireMark(admin, usedMark.id, true);
    expect((await lists.titles(staff)).find((e) => e.id === usedTitle.id)?.retiredAt).not.toBeNull();
    expect((await lists.marks(staff)).find((e) => e.id === usedMark.id)?.retiredAt).not.toBeNull();
  });
});
