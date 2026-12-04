// The Student lifecycle module (lib/students.ts) through its interface, against the local stack,
// signed in as admin, staff, and a Student account so RLS applies.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { MAX_BULK_STUDENTS } from "@/lib/student-list";
import * as students from "@/lib/students";

const fx = setupFixtures();
const madeStudentIds: number[] = [];
const bulkLastNames: string[] = [];

let admin: UserClient;
let staff: UserClient;

beforeAll(async () => {
  const [adminUser, staffUser] = await Promise.all([fx.admin(), fx.staff()]);
  [admin, staff] = await Promise.all([signIn(adminUser), signIn(staffUser)]);
});

afterAll(async () => {
  if (madeStudentIds.length > 0) {
    const { error } = await fx.db.from("students").delete().in("id", madeStudentIds);
    if (error) throw new Error(`Failed to clean up students by id: ${error.message}`);
  }
  if (bulkLastNames.length > 0) {
    const { error } = await fx.db.from("students").delete().in("last_name", bulkLastNames);
    if (error) throw new Error(`Failed to clean up bulk students: ${error.message}`);
  }
});

const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

describe("create, update, and remove", () => {
  test("creates (trimming names), updates Core fields and notes, and removes a Student", async () => {
    const last = uniqueName("Lovelace");
    const updatedLast = uniqueName("Byron");

    const id = await students.create(admin, { firstName: "  Ada  ", lastName: `  ${last}  ` });
    madeStudentIds.push(id);

    const { data: created } = await fx.db
      .from("students")
      .select("first_name, last_name, is_active, notes")
      .eq("id", id)
      .single();
    expect(created).toEqual({
      first_name: "Ada",
      last_name: last,
      is_active: true,
      notes: null,
    });

    await students.update(admin, id, {
      firstName: "  Augusta  ",
      lastName: ` ${updatedLast} `,
      notes: "  Room 12  ",
      isActive: false,
    });
    const { data: updated } = await fx.db
      .from("students")
      .select("first_name, last_name, is_active, notes")
      .eq("id", id)
      .single();
    expect(updated).toEqual({
      first_name: "Augusta",
      last_name: updatedLast,
      is_active: false,
      notes: "Room 12",
    });

    // Blank notes normalize to null.
    await students.update(admin, id, {
      firstName: "Augusta",
      lastName: updatedLast,
      notes: "   ",
      isActive: true,
    });
    const { data: clearedNotes } = await fx.db.from("students").select("notes, is_active").eq("id", id).single();
    expect(clearedNotes).toEqual({ notes: null, is_active: true });

    await students.remove(admin, id);
    const { data: gone } = await fx.db.from("students").select("id").eq("id", id).maybeSingle();
    expect(gone).toBeNull();

    // Removing a missing Student rejects rather than succeeding silently.
    await expect(students.remove(admin, id)).rejects.toEqual(failsWith("errors.invalidSelection"));
  });

  test("validates blank names and unknown or invalid ids", async () => {
    const existing = await fx.student({ firstName: "Ada" });

    await expect(students.create(admin, { firstName: "   ", lastName: "Lovelace" })).rejects.toEqual(
      failsWith("errors.nameRequired"),
    );
    await expect(students.create(admin, { firstName: "Ada", lastName: "" })).rejects.toEqual(
      failsWith("errors.nameRequired"),
    );

    await expect(
      students.update(admin, existing.id, { firstName: " ", lastName: "Lovelace", isActive: true }),
    ).rejects.toEqual(failsWith("errors.nameRequired"));
    await expect(
      students.update(admin, 2 ** 52, { firstName: "Ghost", lastName: "Student", isActive: true }),
    ).rejects.toEqual(failsWith("errors.invalidSelection"));
    await expect(
      students.update(admin, 0, { firstName: "Ghost", lastName: "Student", isActive: true }),
    ).rejects.toEqual(failsWith("errors.invalidSelection"));

    await expect(students.remove(admin, 2 ** 52)).rejects.toEqual(failsWith("errors.invalidSelection"));
    await expect(students.remove(admin, -1)).rejects.toEqual(failsWith("errors.invalidSelection"));
  });
});

describe("createMany", () => {
  test("inserts fresh Students in one batch and skips existing and repeated names", async () => {
    const batchLast = uniqueName("Bulk").replace(/\s+#/, "_");
    bulkLastNames.push(batchLast);

    const existingId = await students.create(admin, { firstName: "Ada", lastName: batchLast });
    madeStudentIds.push(existingId);

    const list = [
      `ada ${batchLast.toUpperCase()}`, // already in DB (case-insensitive)
      `1. Alan ${batchLast}`,
      `${batchLast}, alan`, // repeats line 2
      `Grace\t${batchLast}`,
    ].join("\n");

    const first = await students.createMany(admin, list);
    expect(first).toEqual({ added: 2, skipped: 2 });

    const { data: rows } = await fx.db
      .from("students")
      .select("first_name, last_name")
      .eq("last_name", batchLast)
      .order("first_name");
    expect(rows).toEqual([
      { first_name: "Ada", last_name: batchLast },
      { first_name: "Alan", last_name: batchLast },
      { first_name: "Grace", last_name: batchLast },
    ]);

    // Running the same list again skips everyone cleanly.
    const second = await students.createMany(admin, list);
    expect(second).toEqual({ added: 0, skipped: 4 });
  });

  test("rejects unreadable, empty, and oversized lists", async () => {
    await expect(students.createMany(admin, "   \n")).rejects.toEqual(failsWith("errors.noStudentsInList"));
    await expect(students.createMany(admin, "Ada Lovelace\nJustOneWord")).rejects.toMatchObject({
      constructor: UserError,
      key: "errors.unreadableLines",
      values: { lines: "2" },
    });

    const tooMany = Array.from({ length: MAX_BULK_STUDENTS + 1 }, (_, i) => `Student${i} Overflow`).join("\n");
    await expect(students.createMany(admin, tooMany)).rejects.toMatchObject({
      constructor: UserError,
      key: "errors.tooManyStudents",
      values: { max: MAX_BULK_STUDENTS },
    });
  });
});

describe("setActive", () => {
  test("updates is_active in bulk, deduplicates ids, and validates selection", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const ben = await fx.student({ firstName: "Ben" });

    expect(await students.setActive(admin, [ada.id, ben.id, ada.id], false)).toBe(2);
    const { data: off } = await fx.db.from("students").select("id, is_active").in("id", [ada.id, ben.id]);
    expect(off?.every((s) => !s.is_active)).toBe(true);

    expect(await students.setActive(admin, [ada.id, ben.id], true)).toBe(2);
    const { data: on } = await fx.db.from("students").select("id, is_active").in("id", [ada.id, ben.id]);
    expect(on?.every((s) => s.is_active)).toBe(true);

    await expect(students.setActive(admin, [], false)).rejects.toEqual(failsWith("errors.pickStudents"));
    await expect(students.setActive(admin, [ada.id, "bad"], false)).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );
  });
});

describe("RLS enforcement", () => {
  test("non-admin staff cannot create, bulk-create, or remove Students", async () => {
    const existing = await fx.student({ firstName: "Protected" });

    await expect(students.create(staff, { firstName: "Denied", lastName: uniqueName("Staff") })).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    await expect(students.createMany(staff, `Denied ${uniqueName("Bulk")}`)).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    // DELETE RLS filters the row out (0 rows -> invalidSelection) without deleting it.
    await expect(students.remove(staff, existing.id)).rejects.toEqual(failsWith("errors.invalidSelection"));

    const { data: stillThere } = await fx.db.from("students").select("id").eq("id", existing.id).maybeSingle();
    expect(stillThere?.id).toBe(existing.id);
  });

  test("a Student account cannot create, update, remove, or toggle active state", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const studentClient = await signIn(await fx.studentAccount(ada.id));

    await expect(students.create(studentClient, { firstName: "New", lastName: uniqueName("Stu") })).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    await expect(
      students.update(studentClient, ada.id, { firstName: "Hacked", lastName: ada.last_name, isActive: false }),
    ).rejects.toEqual(failsWith("errors.invalidSelection"));
    await expect(students.remove(studentClient, ada.id)).rejects.toEqual(failsWith("errors.invalidSelection"));
    expect(await students.setActive(studentClient, [ada.id], false)).toBe(0);

    const { data: unchanged } = await fx.db
      .from("students")
      .select("first_name, is_active")
      .eq("id", ada.id)
      .single();
    expect(unchanged).toEqual({ first_name: "Ada", is_active: true });
  });
});

describe("active", () => {
  test("lists the active Students, or only the active members of one Group or Club", async () => {
    const [ada, alan, retired] = await Promise.all([
      fx.student({ firstName: "Ada" }),
      fx.student({ firstName: "Alan" }),
      fx.student({ firstName: "Retired", isActive: false }),
    ]);
    const club = await fx.club("Chess", [ada.id, retired.id]);
    const entry = (s: typeof ada) => ({ id: s.id, firstName: s.first_name, lastName: s.last_name });

    const everyone = await students.active(staff, { groupId: null });
    expect(everyone).toEqual(expect.arrayContaining([entry(ada), entry(alan)]));
    expect(everyone.map((s) => s.id)).not.toContain(retired.id);

    expect(await students.active(staff, { groupId: club.id })).toEqual([entry(ada)]);
  });
});
