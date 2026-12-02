// Attendance's managed lists (Roll call titles and marks) through its data layer, against the
// local stack, signed in as an admin and as staff. The stack is shared, so tests compare the
// entries they created, never whole lists.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as lists from "@/modules/attendance/lists";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const made = { titles: [] as number[], marks: [] as number[] };

let admin: UserClient;
let staff: UserClient;

beforeAll(async () => {
  [admin, staff] = await Promise.all([fx.admin().then(signIn), fx.staff().then(signIn)]);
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

async function newMark(name = "Late", color = "#7c3aed") {
  const id = await lists.addMark(admin, { name: uniqueName(name), color });
  made.marks.push(id);
  return id;
}

/** The error key a call fails with. */
async function failure(call: Promise<unknown>) {
  const error = await call.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(UserError);
  return (error as UserError).key;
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

  test("an admin adds, renames and recolours a mark", async () => {
    const id = await newMark();
    const name = uniqueName("Sick");

    await lists.updateMark(admin, id, { name, color: "#0891b2" });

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
    expect(await failure(lists.addMark(admin, { name: uniqueName("Odd"), color: "red" }))).toBe("attendance.errors.invalidColour");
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
