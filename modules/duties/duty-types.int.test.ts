// Duties' managed catalog of Duty types through its server-only data layer, against the local
// stack, signed in as admin, staff, and a linked Student account. The tests share one Facility, so they
// compare the entries they created and clean up in afterAll.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueDutyTypeCode, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { sortByDutyOrder } from "@/modules/duties/duty-order";
import * as catalog from "@/modules/duties/duty-types";

const fx = setupFixtures();
const made: number[] = [];
const madeAreas: number[] = [];

let admin: UserClient;
let staff: UserClient;
let studentClient: UserClient;


beforeAll(async () => {
  const [adminUser, staffUser, student] = await Promise.all([
    fx.facilityAdmin(),
    fx.staff(),
    fx.student({ firstName: "Ada", lastName: "Duties" }),
  ]);
  const studentAccount = await fx.studentAccount(student.id);
  [admin, staff, studentClient] = await Promise.all([
    signIn(adminUser),
    signIn(staffUser),
    signIn(studentAccount),
  ]);
});

afterAll(async () => {
  if (made.length > 0) {
    await fx.db.from("duty_types").delete().in("id", made);
  }
  if (madeAreas.length > 0) {
    await fx.db.from("duty_areas").delete().in("id", madeAreas);
  }
});

async function newDutyArea(name = "Kitchen area") {
  const id = await catalog.addDutyArea(admin, { name: uniqueName(name) });
  madeAreas.push(id);
  return id;
}

async function newDutyType(
  name = "Kitchen cleanup",
  description?: string | null,
  code: string = uniqueDutyTypeCode(),
  areaId?: number,
) {
  const id = await catalog.addDutyType(admin, { name: uniqueName(name), code, description, areaId });
  made.push(id);
  return id;
}

async function failure(call: Promise<unknown>) {
  const error = await call.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(UserError);
  return error as UserError;
}

const ids = (list: catalog.DutyType[], only: number[]) =>
  list.map((e) => e.id).filter((id) => only.includes(id));

describe("Duty types catalog", () => {
  test("an admin adds Duty types with normalized short codes and optional multiline instructions, and staff read them in order", async () => {
    const code1 = uniqueDutyTypeCode();
    const first = await newDutyType("Kitchen cleanup", "Wipe counters\r\nSweep floor", `  ${code1.toLowerCase()}  `);
    const second = await newDutyType("Tea service", undefined, "çö1");

    const all = await catalog.dutyTypes(staff);

    expect(ids(all, [first, second])).toEqual([first, second]);
    expect(all.find((d) => d.id === first)).toMatchObject({
      code: code1,
      description: "Wipe counters\nSweep floor",
    });
    expect(all.find((d) => d.id === second)).toMatchObject({
      code: "ÇÖ1",
      description: null,
    });
    expect(all.at(-1)?.id).toBe(second);
  });

  test("an admin adds Reps with no Duty area, listed after every Duty area and reordered among Reps", async () => {
    const duty = await newDutyType("Hall sweep");
    const add = async (name: string) => {
      const id = await catalog.addDutyType(admin, {
        name: uniqueName(name),
        code: uniqueDutyTypeCode(),
        kind: "rep",
        areaId: (await catalog.dutyAreas(admin))[0].id,
      });
      made.push(id);
      return id;
    };
    const floor = await add("Floor rep");
    const klass = await add("Class rep");

    expect(await catalog.moveDutyType(admin, klass, true)).toBe(true);
    await catalog.updateDutyType(admin, floor, { name: "Floor rep renamed", code: uniqueDutyTypeCode(), areaId: 1 });

    const all = await catalog.dutyTypes(staff);
    expect(all.find((d) => d.id === floor)).toMatchObject({ kind: "rep", areaId: null, areaName: null });
    expect(all.find((d) => d.id === duty)).toMatchObject({ kind: "duty" });
    expect(ids(all, [floor, klass, duty])).toEqual([duty, klass, floor]);
    expect(all.at(-1)?.kind).toBe("rep");
  });

  test("an admin edits name, short code, and instructions in place and reorders entries", async () => {
    const codeA = uniqueDutyTypeCode();
    const codeB = uniqueDutyTypeCode();
    const newCodeA = uniqueDutyTypeCode();
    const a = await newDutyType("Hallway care", "Sweep hallway", codeA);
    const b = await newDutyType("Trash duty", undefined, codeB);
    const renamed = uniqueName("Hallway & stairs");

    await catalog.updateDutyType(admin, a, {
      name: renamed,
      code: ` ${newCodeA.toLowerCase()} `,
      description: "Line 1\nLine 2",
    });
    expect(await catalog.moveDutyType(admin, b, true)).toBe(true);

    const all = await catalog.dutyTypes(staff);
    expect(ids(all, [a, b])).toEqual([b, a]);
    expect(all.find((d) => d.id === a)).toMatchObject({
      name: renamed,
      code: newCodeA,
      description: "Line 1\nLine 2",
    });

    // Clearing instructions stores null while preserving the updated code.
    await catalog.updateDutyType(admin, a, { name: renamed, code: newCodeA, description: "   " });
    expect((await catalog.dutyTypes(staff)).find((d) => d.id === a)).toMatchObject({
      code: newCodeA,
      description: null,
    });

    // Updating a Duty type's code frees the previous code for reuse.
    const reuseId = await newDutyType("Reused code duty", undefined, codeA);
    expect((await catalog.dutyTypes(staff)).find((d) => d.id === reuseId)?.code).toBe(codeA);
  });

  test("retiring and restoring uses retire_duty_type and returns zero counts when unused", async () => {
    const id = await newDutyType("Seasonal garden");

    const retiredRes = await catalog.retireDutyType(admin, id, true);
    expect(retiredRes).toEqual({ activeCleared: 0, draftCleared: 0, affectedStudents: [] });

    const afterRetire = await catalog.dutyTypes(staff);
    expect(afterRetire.find((d) => d.id === id)?.retiredAt).not.toBeNull();
    expect(catalog.activeDutyTypes(afterRetire).map((d) => d.id)).not.toContain(id);

    const restoredRes = await catalog.retireDutyType(admin, id, false);
    expect(restoredRes).toEqual({ activeCleared: 0, draftCleared: 0, affectedStudents: [] });
    expect(catalog.activeDutyTypes(await catalog.dutyTypes(staff)).map((d) => d.id)).toContain(id);
  });

  test("an admin deletes an unused Duty type", async () => {
    const id = await newDutyType("Accidental chore");

    await catalog.deleteDutyType(admin, id);

    expect((await catalog.dutyTypes(staff)).map((d) => d.id)).not.toContain(id);
  });

  test("rejects blank, over-length, invalid, and duplicate names or codes (including retired codes)", async () => {
    const id = await newDutyType("Laundry room");
    const retiredId = await newDutyType("Retired room");
    await catalog.retireDutyType(admin, retiredId, true);

    const all = await catalog.dutyTypes(staff);
    const taken = all.find((d) => d.id === id)!;
    const retiredTaken = all.find((d) => d.id === retiredId)!;

    expect((await failure(catalog.addDutyType(admin, { name: "   ", code: uniqueDutyTypeCode() }))).key).toBe(
      "errors.nameRequired",
    );
    expect(
      (
        await failure(
          catalog.addDutyType(admin, {
            name: "a".repeat(catalog.DUTY_TYPE_NAME_MAX + 1),
            code: uniqueDutyTypeCode(),
          }),
        )
      ).key,
    ).toBe("duties.errors.nameTooLong");
    expect(
      (
        await failure(
          catalog.addDutyType(admin, {
            name: uniqueName("Long desc"),
            code: uniqueDutyTypeCode(),
            description: "b".repeat(catalog.DUTY_TYPE_DESCRIPTION_MAX + 1),
          }),
        )
      ).key,
    ).toBe("duties.errors.descriptionTooLong");
    expect(
      (
        await failure(
          catalog.addDutyType(admin, { name: `  ${taken.name.toUpperCase()}  `, code: uniqueDutyTypeCode() }),
        )
      ).key,
    ).toBe("duties.errors.nameTaken");

    // Code validation errors.
    expect((await failure(catalog.addDutyType(admin, { name: uniqueName("Blank code"), code: "   " }))).key).toBe(
      "duties.errors.codeRequired",
    );
    expect((await failure(catalog.addDutyType(admin, { name: uniqueName("Long code"), code: "ABCDE" }))).key).toBe(
      "duties.errors.codeTooLong",
    );
    expect((await failure(catalog.addDutyType(admin, { name: uniqueName("Spaced code"), code: "A B" }))).key).toBe(
      "duties.errors.codeInvalid",
    );
    expect((await failure(catalog.addDutyType(admin, { name: uniqueName("Symbol code"), code: "AB-1" }))).key).toBe(
      "duties.errors.codeInvalid",
    );

    // Duplicate code against active Duty type (case-insensitive).
    expect(
      (
        await failure(
          catalog.addDutyType(admin, { name: uniqueName("Dup active code"), code: taken.code.toLowerCase() }),
        )
      ).key,
    ).toBe("duties.errors.codeTaken");

    // Duplicate code against retired Duty type (both on add and on update).
    expect(
      (
        await failure(
          catalog.addDutyType(admin, {
            name: uniqueName("Dup retired code"),
            code: retiredTaken.code.toLowerCase(),
          }),
        )
      ).key,
    ).toBe("duties.errors.codeTaken");
    expect(
      (
        await failure(
          catalog.updateDutyType(admin, id, {
            name: taken.name,
            code: retiredTaken.code.toLowerCase(),
          }),
        )
      ).key,
    ).toBe("duties.errors.codeTaken");
  });

  test("non-admin staff cannot mutate Duty types, and Student accounts see nothing", async () => {
    const id = await newDutyType("Admin only");

    expect(
      (await failure(catalog.addDutyType(staff, { name: uniqueName("Sneaky"), code: uniqueDutyTypeCode() }))).key,
    ).toBe("errors.forbidden");
    expect(
      (await failure(catalog.updateDutyType(staff, id, { name: uniqueName("Sneaky"), code: uniqueDutyTypeCode() })))
        .key,
    ).toBe("errors.invalidSelection");
    expect((await failure(catalog.moveDutyType(staff, id, true))).key).toBe("errors.forbidden");
    expect((await failure(catalog.retireDutyType(staff, id, true))).key).toBe("errors.forbidden");
    expect((await failure(catalog.deleteDutyType(staff, id))).key).toBe("errors.invalidSelection");

    // Student accounts see zero rows and cannot write.
    expect(await catalog.dutyTypes(studentClient)).toEqual([]);
    expect(
      (
        await failure(
          catalog.addDutyType(studentClient, { name: uniqueName("Student sneaky"), code: uniqueDutyTypeCode() }),
        )
      ).key,
    ).toBe("errors.forbidden");
  });
});

describe("Duty areas catalog", () => {
  test("admin adds, renames, reorders, and deletes Duty areas; staff read them and students see nothing", async () => {
    const initialAreas = await catalog.dutyAreas(staff);
    const defaultArea = initialAreas.find((a) => a.isDefault);
    expect(defaultArea).toBeDefined();

    const a1 = await newDutyArea("Kitchen Zone");
    const a2 = await newDutyArea("Hallway Zone");

    const renamedA1 = uniqueName("Kitchen & Dining");
    await catalog.renameDutyArea(admin, a1, { name: `  ${renamedA1}  ` });

    // Reorder a2 above a1.
    expect(await catalog.moveDutyArea(admin, a2, true)).toBe(true);
    const areasAfterMove = await catalog.dutyAreas(staff);
    const orderedIds = areasAfterMove.map((a) => a.id).filter((id) => id === a1 || id === a2);
    expect(orderedIds).toEqual([a2, a1]);
    expect(areasAfterMove.find((a) => a.id === a1)?.name).toBe(renamedA1);

    // Duplicate name (case-insensitive + whitespace) rejected.
    expect((await failure(catalog.addDutyArea(admin, { name: ` ${renamedA1.toUpperCase()} ` }))).key).toBe(
      "duties.errors.areaNameTaken",
    );

    // Default area cannot be deleted.
    expect((await failure(catalog.deleteDutyArea(admin, defaultArea!.id))).key).toBe(
      "duties.errors.cannotDeleteDefaultArea",
    );

    // Staff cannot mutate areas; Student accounts see zero areas.
    expect((await failure(catalog.addDutyArea(staff, { name: uniqueName("Sneaky area") }))).key).toBe(
      "errors.forbidden",
    );
    expect((await failure(catalog.moveDutyArea(staff, a1, true))).key).toBe("errors.forbidden");
    expect((await failure(catalog.deleteDutyArea(staff, a1))).key).toBe("errors.forbidden");
    expect(await catalog.dutyAreas(studentClient)).toEqual([]);
  });

  test("Duty types default to default area, sort canonically by (area, duty), reorder within area, and move to default on area delete", async () => {
    const defaultArea = (await catalog.dutyAreas(staff)).find((a) => a.isDefault)!;
    const areaA = await newDutyArea("Area Alpha");
    const areaB = await newDutyArea("Area Beta");

    const dtDefault = await newDutyType("Default chore");
    const dtA1 = await newDutyType("Alpha One", null, uniqueDutyTypeCode(), areaA);
    const dtA2 = await newDutyType("Alpha Two", null, uniqueDutyTypeCode(), areaA);
    const dtARetired = await newDutyType("Alpha Retired", null, uniqueDutyTypeCode(), areaA);
    await catalog.retireDutyType(admin, dtARetired, true);
    const dtB1 = await newDutyType("Beta One", null, uniqueDutyTypeCode(), areaB);

    // Check areaId/areaName populated and canonical ordering (defaultArea < areaA < areaB).
    let list = await catalog.dutyTypes(staff);
    expect(list.find((d) => d.id === dtDefault)).toMatchObject({
      areaId: defaultArea.id,
      areaName: defaultArea.name,
    });
    expect(ids(list, [dtDefault, dtA1, dtA2, dtARetired, dtB1])).toEqual([
      dtDefault,
      dtA1,
      dtA2,
      dtARetired,
      dtB1,
    ]);

    // Within-area reorder stops at top of areaA and moves dtA2 above dtA1.
    expect(await catalog.moveDutyType(admin, dtA1, true)).toBe(false);
    expect(await catalog.moveDutyType(admin, dtA2, true)).toBe(true);

    // Moving dtB1 into areaA via updateDutyType appends it to the end of areaA.
    const dtB1Row = list.find((d) => d.id === dtB1)!;
    await catalog.updateDutyType(admin, dtB1, {
      name: dtB1Row.name,
      code: dtB1Row.code,
      description: dtB1Row.description,
      areaId: areaA,
    });

    list = await catalog.dutyTypes(staff);
    expect(ids(list, [dtA1, dtA2, dtARetired, dtB1])).toEqual([dtA2, dtA1, dtARetired, dtB1]);
    expect(list.find((d) => d.id === dtB1)?.areaId).toBe(areaA);

    // Deleting areaA moves all 4 Duty types (including retired dtARetired) to end of defaultArea preserving order.
    const movedCount = await catalog.deleteDutyArea(admin, areaA);
    expect(movedCount).toBe(4);

    list = await catalog.dutyTypes(staff);
    for (const id of [dtA2, dtA1, dtARetired, dtB1]) {
      expect(list.find((d) => d.id === id)?.areaId).toBe(defaultArea.id);
    }
    expect(ids(list, [dtDefault, dtA2, dtA1, dtARetired, dtB1])).toEqual([
      dtDefault,
      dtA2,
      dtA1,
      dtARetired,
      dtB1,
    ]);
  });

  test("each Duty type carries its Duty area's position, so any subset sorts back into catalog order", async () => {
    const areaA = await newDutyArea("Area Gamma");
    const areaB = await newDutyArea("Area Delta");
    // Move Delta above Gamma so area order and creation order disagree.
    expect(await catalog.moveDutyArea(admin, areaB, true)).toBe(true);

    const a1 = await newDutyType("Gamma One", null, uniqueDutyTypeCode(), areaA);
    const a2 = await newDutyType("Gamma Two", null, uniqueDutyTypeCode(), areaA);
    const b1 = await newDutyType("Delta One", null, uniqueDutyTypeCode(), areaB);

    const [areas, list] = await Promise.all([catalog.dutyAreas(staff), catalog.dutyTypes(staff)]);
    const positionOf = (areaId: number) => areas.find((a) => a.id === areaId)!.position;
    const mine = list.filter((d) => [a1, a2, b1].includes(d.id));

    for (const entry of mine) {
      expect(entry.areaPosition).toBe(positionOf(entry.areaId!));
    }
    expect(mine.map((d) => d.id)).toEqual([b1, a1, a2]);
    expect(sortByDutyOrder([...mine].reverse()).map((d) => d.id)).toEqual([b1, a1, a2]);
  });
});
