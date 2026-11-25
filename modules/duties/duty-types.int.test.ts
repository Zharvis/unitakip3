// Duties' managed catalog of Duty types through its server-only data layer, against the local
// stack, signed in as admin, staff, and a linked Student account. The stack is shared, so tests
// compare the entries they created and clean up in afterAll.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import type { Action, HistoryEntry, HistoryNames, RowData } from "@/lib/history";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import * as catalog from "@/modules/duties/duty-types";
import { history } from "@/modules/registry";

const fx = setupFixtures();
const made: number[] = [];

let admin: UserClient;
let staff: UserClient;
let studentClient: UserClient;

beforeAll(async () => {
  const [adminUser, staffUser, student] = await Promise.all([
    fx.admin(),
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
});

async function newDutyType(name = "Kitchen cleanup", description?: string | null) {
  const id = await catalog.addDutyType(admin, { name: uniqueName(name), description });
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
  test("an admin adds Duty types with optional multiline instructions, and staff read them in order", async () => {
    const first = await newDutyType("Kitchen cleanup", "Wipe counters\r\nSweep floor");
    const second = await newDutyType("Tea service");

    const all = await catalog.dutyTypes(staff);

    expect(ids(all, [first, second])).toEqual([first, second]);
    expect(all.find((d) => d.id === first)?.description).toBe("Wipe counters\nSweep floor");
    expect(all.find((d) => d.id === second)?.description).toBeNull();
    expect(all.at(-1)?.id).toBe(second);
  });

  test("an admin edits name and instructions in place and reorders entries", async () => {
    const a = await newDutyType("Hallway care", "Sweep hallway");
    const b = await newDutyType("Trash duty");
    const renamed = uniqueName("Hallway & stairs");

    await catalog.updateDutyType(admin, a, { name: renamed, description: "Line 1\nLine 2" });
    expect(await catalog.moveDutyType(admin, b, true)).toBe(true);

    const all = await catalog.dutyTypes(staff);
    expect(ids(all, [a, b])).toEqual([b, a]);
    expect(all.find((d) => d.id === a)).toMatchObject({
      name: renamed,
      description: "Line 1\nLine 2",
    });

    // Clearing instructions stores null.
    await catalog.updateDutyType(admin, a, { name: renamed, description: "   " });
    expect((await catalog.dutyTypes(staff)).find((d) => d.id === a)?.description).toBeNull();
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

  test("rejects blank, over-length, and case-insensitive duplicate names", async () => {
    const id = await newDutyType("Laundry room");
    const taken = (await catalog.dutyTypes(staff)).find((d) => d.id === id)!;

    expect((await failure(catalog.addDutyType(admin, { name: "   " }))).key).toBe("errors.nameRequired");
    expect(
      (await failure(catalog.addDutyType(admin, { name: "a".repeat(catalog.DUTY_TYPE_NAME_MAX + 1) }))).key,
    ).toBe("duties.errors.nameTooLong");
    expect(
      (
        await failure(
          catalog.addDutyType(admin, {
            name: uniqueName("Long desc"),
            description: "b".repeat(catalog.DUTY_TYPE_DESCRIPTION_MAX + 1),
          }),
        )
      ).key,
    ).toBe("duties.errors.descriptionTooLong");
    expect(
      (await failure(catalog.addDutyType(admin, { name: `  ${taken.name.toUpperCase()}  ` }))).key,
    ).toBe("duties.errors.nameTaken");
  });

  test("non-admin staff cannot mutate Duty types, and Student accounts see nothing", async () => {
    const id = await newDutyType("Admin only");

    expect((await failure(catalog.addDutyType(staff, { name: uniqueName("Sneaky") }))).key).toBe("errors.forbidden");
    expect((await failure(catalog.updateDutyType(staff, id, { name: uniqueName("Sneaky") }))).key).toBe(
      "errors.invalidSelection",
    );
    expect((await failure(catalog.moveDutyType(staff, id, true))).key).toBe("errors.forbidden");
    expect((await failure(catalog.retireDutyType(staff, id, true))).key).toBe("errors.forbidden");
    expect((await failure(catalog.deleteDutyType(staff, id))).key).toBe("errors.invalidSelection");

    // Student accounts see zero rows and cannot write.
    expect(await catalog.dutyTypes(studentClient)).toEqual([]);
    expect((await failure(catalog.addDutyType(studentClient, { name: uniqueName("Student sneaky") }))).key).toBe(
      "errors.forbidden",
    );
  });

  test("records create, edit, retire, restore, and delete in Core History under Duties → Duty types", async () => {
    const i18n = createI18n(localeSettings("en"), en);
    const names: HistoryNames = { student: (id) => `#${id}`, group: (id) => `#${id}` };

    const originalName = uniqueName("History chore");
    const updatedName = uniqueName("History chore v2");
    const id = await catalog.addDutyType(admin, { name: originalName, description: "Step 1" });
    made.push(id);

    await catalog.updateDutyType(admin, id, { name: updatedName, description: "Step 1\nStep 2" });
    await catalog.retireDutyType(admin, id, true);
    await catalog.retireDutyType(admin, id, false);
    await catalog.deleteDutyType(admin, id);

    const { data: logRows, error } = await staff
      .from("audit_log")
      .select("id, table_name, row_id, action, old_data, new_data")
      .in("table_name", history.tables({ module: "duties", kind: "dutyTypes" }))
      .eq("row_id", id)
      .order("id", { ascending: true });
    expect(error).toBeNull();

    const entries: HistoryEntry[] = (logRows ?? []).map((r) => ({
      table: r.table_name,
      action: r.action as Action,
      before: r.old_data as RowData | null,
      after: r.new_data as RowData | null,
    }));

    expect(entries.map((e) => e.action)).toEqual(["insert", "update", "update", "update", "delete"]);
    expect(history.changes(entries[1])).toEqual(["name", "description"]);
    expect(history.summary("duty_types", entries[2].after!, i18n, names)).toBe(`${updatedName} · retired`);
    expect(history.summary("duty_types", entries[3].after!, i18n, names)).toBe(updatedName);
    expect(history.tableLabel(i18n, entries[0], () => "group")).toBe("duty type");
  });
});
