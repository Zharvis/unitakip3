// Attendance's managed lists (Roll call titles and marks) through its data layer, against the
// local stack, signed in as an admin and as staff. The tests share one Facility, so they compare the
// entries they created, never whole lists.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueMarkCode, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as lists from "@/modules/attendance/lists";
import { type Levels } from "@/modules/attendance/rate";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const made = { titles: [] as number[], marks: [] as number[] };

let admin: UserClient;
let staff: UserClient;

beforeAll(async () => {
  const adminUser = await fx.facilityAdmin();
  [admin, staff] = await Promise.all([signIn(adminUser), fx.staff().then(signIn)]);
});

afterAll(async () => {
  await fx.db.from("roll_call_titles").delete().in("id", made.titles);
  await fx.db.from("roll_call_marks").delete().in("id", made.marks);
});

async function newTitle(name = "Evening roll call") {
  const id = await lists.addTitle(admin, { name: uniqueName(name) });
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

    await lists.updateTitle(admin, a, { name });
    await lists.moveTitle(admin, b, true);

    const titles = await lists.titles(staff);
    expect(ids(titles, [a, b])).toEqual([b, a]);
    expect(titles.find((t) => t.id === a)?.name).toBe(name);
  });

  test("an admin gives a title a usual time, changes it and takes it away", async () => {
    const id = await lists.addTitle(admin, { name: uniqueName("Study hall"), usualTime: "16:30" });
    made.titles.push(id);
    const usualTime = async () => (await lists.titles(staff)).find((t) => t.id === id)?.usualTime;
    expect(await usualTime()).toBe("16:30");

    await lists.updateTitle(admin, id, { name: uniqueName("Study hall"), usualTime: "17:05" });
    expect(await usualTime()).toBe("17:05");

    await lists.updateTitle(admin, id, { name: uniqueName("Study hall"), usualTime: "" });
    expect(await usualTime()).toBeNull();
  });

  test.each(["25:00", "7:30", "noon"])("a usual time like %s is refused", async (usualTime) => {
    expect(await failure(lists.addTitle(admin, { name: uniqueName("Odd"), usualTime }))).toBe("attendance.errors.usualTimeInvalid");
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

    expect(await failure(lists.addTitle(admin, { name: "   " }))).toBe("errors.nameRequired");
    expect(await failure(lists.addTitle(admin, { name: taken.name }))).toBe("attendance.errors.titleTaken");
  });

  test("staff can't change titles", async () => {
    const id = await newTitle();

    expect(await failure(lists.addTitle(staff, { name: uniqueName("Sneaky") }))).toBe("errors.forbidden");
    expect(await failure(lists.updateTitle(staff, id, { name: uniqueName("Sneaky") }))).toBe("errors.invalidSelection");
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
  /** Sets only a mark's weight, as `client`: its name, colour and code stay. */
  const weigh = async (client: UserClient, id: number, weight: number | null) => {
    const { name, color, code } = (await lists.marks(admin)).find((m) => m.id === id)!;
    return lists.updateMark(client, id, { name, color, code, weight });
  };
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

    await weigh(admin, id, 75);
    expect(await weight(id)).toBe(75);
    await weigh(admin, id, 0);
    expect(await weight(id)).toBe(0);
    await weigh(admin, id, null);
    expect(await weight(id)).toBeNull();
  });

  test("a weight off the 5% steps or outside 0–100 is refused", async () => {
    const id = await newMark();

    for (const bad of [-5, 3, 72, 105, 50.5, Number.NaN]) {
      expect(await failure(weigh(admin, id, bad))).toBe("attendance.errors.weightInvalid");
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

    expect(await failure(weigh(admin, present.id, 90))).toBe("attendance.errors.weightFixed");
    expect(await failure(weigh(admin, present.id, null))).toBe("attendance.errors.weightFixed");
    expect(await failure(weigh(admin, absent.id, 5))).toBe("attendance.errors.weightFixed");
    expect(await weight(present.id)).toBe(100);
    expect(await weight(absent.id)).toBe(0);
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

    expect(await failure(weigh(staff, id, 50))).toBe("errors.invalidSelection");
    expect(await failure(weigh(student, id, 50))).toBe("errors.invalidSelection");
    expect(await weight(id)).toBeNull();
  });
});

describe("Tap order", () => {
  /** Sets only whether a mark is on the tap order, as `client`: the rest of it stays. */
  const setOnTap = async (client: UserClient, id: number, onTap: boolean) => {
    const { name, color, code } = (await lists.marks(admin)).find((m) => m.id === id)!;
    return lists.updateMark(client, id, { name, color, code, onTap });
  };
  const onTap = async (id: number, client = staff) => (await lists.marks(client)).find((m) => m.id === id)!.onTap;
  const keyed = async (key: lists.MarkKey) => (await lists.marks(staff)).find((m) => m.key === key)!;

  test("present and absent start on it; excused and a new mark don't", async () => {
    expect((await keyed("present")).onTap).toBe(true);
    expect((await keyed("absent")).onTap).toBe(true);
    expect((await keyed("excused")).onTap).toBe(false);
    expect(await onTap(await newMark())).toBe(false);
  });

  test("an admin puts a mark on it and takes it off; an edit without it keeps it; a Roll call taker reads it", async () => {
    const id = await newMark();
    const taker = await signIn(await fx.rollCallTaker((await fx.student()).id));

    await setOnTap(admin, id, true);
    expect(await onTap(id, taker)).toBe(true);

    await lists.updateMark(admin, id, { name: uniqueName("Renamed"), color: "#0891b2", code: await code(id) });
    expect(await onTap(id)).toBe(true);

    await setOnTap(admin, id, false);
    expect(await onTap(id)).toBe(false);
  });

  test("present and absent can't be taken off it", async () => {
    for (const key of ["present", "absent"] as const) {
      const { id } = await keyed(key);
      expect(await failure(setOnTap(admin, id, false))).toBe("attendance.errors.tapFixed");
      expect(await onTap(id)).toBe(true);
    }
  });

  test("staff can't change it", async () => {
    const id = await newMark();

    expect(await failure(setOnTap(staff, id, true))).toBe("errors.invalidSelection");
    expect(await onTap(id)).toBe(false);
  });
});

describe("Editing a mark", () => {
  /** A mark as staff read it in Settings: its fields, weight and linked Locations. */
  const read = async (id: number) => {
    const m = (await lists.weightedMarks(staff)).find((e) => e.id === id)!;
    const { data } = await staff.from("roll_call_mark_locations").select("location_id").eq("mark_id", id).order("location_id");
    return { name: m.name, color: m.color, code: m.code, weight: m.weight, locations: (data ?? []).map((l) => l.location_id) };
  };

  test("an admin saves the name, colour, code, weight and Mark links together", async () => {
    const id = await newMark();
    const [hall, yard] = await Promise.all([fx.location("Hall"), fx.location("Yard")]);
    const edit = { name: uniqueName("Trip"), color: "#0891b2", code: uniqueMarkCode() };

    await lists.updateMark(admin, id, { ...edit, weight: 50, locationIds: [yard.id, hall.id] });

    expect(await read(id)).toEqual({ ...edit, weight: 50, locations: [hall.id, yard.id].sort((a, b) => a - b) });

    // Leaving out the weight and the links keeps them.
    await lists.updateMark(admin, id, { ...edit, name: `${edit.name}!` });
    expect(await read(id)).toMatchObject({ name: `${edit.name}!`, weight: 50, locations: [hall.id, yard.id].sort((a, b) => a - b) });

    // No links unlinks them all.
    await lists.updateMark(admin, id, { ...edit, locationIds: [] });
    expect((await read(id)).locations).toEqual([]);
  });

  test("an invalid weight changes nothing", async () => {
    const id = await newMark();
    const hall = await fx.location("Hall");
    const before = await read(id);
    const edit = { name: uniqueName("Changed"), color: "#0891b2", code: uniqueMarkCode(), locationIds: [hall.id] };

    for (const bad of [72, -5, Number.NaN]) {
      expect(await failure(lists.updateMark(admin, id, { ...edit, weight: bad }))).toBe("attendance.errors.weightInvalid");
    }

    expect(await read(id)).toEqual(before);
  });

  test("a weight the database refuses rolls back the rest of the edit", async () => {
    const id = await newMark();
    const hall = await fx.location("Hall");
    const before = await read(id);

    // Past the data layer's own check, so the database's is the one that refuses.
    const { error } = await admin.rpc("update_roll_call_mark", {
      p_id: id,
      p_name: uniqueName("Changed"),
      p_color: "#0891b2",
      p_code: uniqueMarkCode(),
      p_set_weight: true,
      p_weight: 72,
      p_set_locations: true,
      p_location_ids: [hall.id],
    });

    expect(error?.code).toBe("23514");
    expect(await read(id)).toEqual(before);
  });

  test("a fixed weight changes nothing: present keeps its name and 100%", async () => {
    const present = (await lists.weightedMarks(staff)).find((m) => m.key === "present")!;
    const before = await read(present.id);

    expect(
      await failure(lists.updateMark(admin, present.id, { name: uniqueName("Here"), color: present.color, code: present.code, weight: 90 })),
    ).toBe("attendance.errors.weightFixed");

    expect(await read(present.id)).toEqual(before);
  });

  test("a Location linked to another mark changes nothing", async () => {
    const [other, id] = [await newMark(), await newMark()];
    const [hall, yard] = await Promise.all([fx.location("Hall"), fx.location("Yard")]);
    await lists.updateMark(admin, other, { name: uniqueName("Other"), color: "#7c3aed", code: await code(other), locationIds: [hall.id] });
    const before = await read(id);

    expect(
      await failure(
        lists.updateMark(admin, id, { name: uniqueName("Clash"), color: "#0891b2", code: uniqueMarkCode(), weight: 25, locationIds: [yard.id, hall.id] }),
      ),
    ).toBe("attendance.errors.locationLinked");

    expect(await read(id)).toEqual(before);
    expect((await read(other)).locations).toEqual([hall.id]);
  });

  test("an unknown Location is an invalid selection, and staff can't edit a mark", async () => {
    const id = await newMark();
    const before = await read(id);
    const edit = { name: uniqueName("Nowhere"), color: "#0891b2", code: uniqueMarkCode() };

    expect(await failure(lists.updateMark(admin, id, { ...edit, locationIds: [2 ** 40] }))).toBe("errors.invalidSelection");
    expect(await failure(lists.updateMark(staff, id, { ...edit, weight: 50, locationIds: [] }))).toBe("errors.invalidSelection");
    expect(await read(id)).toEqual(before);
  });
});

describe("Rate band levels", () => {
  // The levels are one row for the whole Facility: put back whatever was there.
  let before: Levels;
  beforeAll(async () => {
    before = (await lists.rateLevels(staff))!;
  });
  afterAll(async () => {
    const facilityId = await fx.ownFacilityId();
    await fx.db.from("attendance_settings").update({ yellow_from: before.lower, green_from: before.upper }).eq("facility_id", facilityId);
  });

  test("start at 75% (yellow from) and 90% (green from)", async () => {
    // Read before any test here changed them, so they are what a new Facility starts with.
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
      const { error } = await admin.from("attendance_settings").update(bad).gt("facility_id", 0);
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
      expect(await lists.rateLevels(user)).toBeNull();
    }
    expect(await lists.rateLevels(staff)).toEqual({ lower: 65, upper: 85 });
  });
});

describe("which entries Roll calls use", () => {
  test("a title or mark is used once a Roll call has it, and then can only be retired", async () => {
    const { t } = createI18n(localeSettings("en"), en);
    const [usedTitle, freeTitle] = await Promise.all([fx.rollCallTitle(), fx.rollCallTitle()]);
    const [usedMark, freeMark] = await Promise.all([fx.rollCallMark(), fx.rollCallMark()]);
    const student = await fx.student();
    const { id: rollCall } = await rollCalls.start(admin, t, { titleId: usedTitle.id, scope: { kind: "selection" }, studentIds: [student.id] });
    await rollCalls.setMark(admin, rollCall, student.id, usedMark.id);

    const read = await lists.settings(admin);
    const used = (list: { id: number; used: boolean }[], only: number[]) =>
      Object.fromEntries(list.filter((e) => only.includes(e.id)).map((e) => [e.id, e.used]));
    expect(used(read.titles, [usedTitle.id, freeTitle.id])).toEqual({ [usedTitle.id]: true, [freeTitle.id]: false });
    expect(used(read.marks, [usedMark.id, freeMark.id])).toEqual({ [usedMark.id]: true, [freeMark.id]: false });
    expect(await failure(lists.deleteTitle(admin, usedTitle.id))).toBe("attendance.errors.inUse");
    expect(await failure(lists.deleteMark(admin, usedMark.id))).toBe("attendance.errors.inUse");
    await lists.retireTitle(admin, usedTitle.id, true);
    await lists.retireMark(admin, usedMark.id, true);
    expect((await lists.titles(staff)).find((e) => e.id === usedTitle.id)?.retiredAt).not.toBeNull();
    expect((await lists.marks(staff)).find((e) => e.id === usedMark.id)?.retiredAt).not.toBeNull();
  });
});

describe("Attendance Settings' read", () => {
  test("has every title and mark in list order, each mark's weight and Mark links, and the Rate band levels", async () => {
    const [title, id] = await Promise.all([newTitle(), newMark()]);
    const hall = await fx.location("Hall");
    await lists.updateMark(admin, id, { name: uniqueName("Linked"), color: "#0891b2", code: await code(id), weight: 40, locationIds: [hall.id] });

    const read = await lists.settings(staff);

    expect(read.titles.map((e) => e.id)).toEqual((await lists.titles(staff)).map((e) => e.id));
    expect(read.marks.map((e) => e.id)).toEqual((await lists.marks(staff)).map((e) => e.id));
    expect(read.titles.find((e) => e.id === title)).toMatchObject({ used: false });
    expect(read.marks.find((e) => e.id === id)).toMatchObject({ weight: 40, locationIds: [hall.id], used: false });
    expect(read.marks.find((e) => e.key === "present")).toMatchObject({ weight: 100, locationIds: [] });
    expect(read.levels).toEqual(await lists.rateLevels(staff));
  });
});
