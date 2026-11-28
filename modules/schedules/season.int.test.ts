// The Season module (modules/schedules/season.ts) through its interface, against the local stack,
// signed in as admin and staff so RLS applies.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { getSeasons } from "@/modules/schedules/data";
import * as season from "@/modules/schedules/season";

const fx = setupFixtures();
const madeSeasons: number[] = [];

let admin: UserClient;
let staff: UserClient;

beforeAll(async () => {
  const [adminUser, staffUser] = await Promise.all([fx.admin(), fx.staff()]);
  [admin, staff] = await Promise.all([signIn(adminUser), signIn(staffUser)]);
});

afterAll(async () => {
  if (madeSeasons.length > 0) {
    const { error } = await fx.db.from("seasons").delete().in("id", madeSeasons);
    if (error) throw new Error(`Failed to clean up seasons: ${error.message}`);
  }
});

describe("Season commands", () => {
  test("creates (trimming name and parsing sortOrder), renames, moves, and removes a Season", async () => {
    const name1 = uniqueName("Winter");
    const name2 = uniqueName("Summer");
    const renamed = uniqueName("Spring");

    const id1 = await season.create(admin, { name: `  ${name1}  `, sortOrder: "9001" });
    madeSeasons.push(id1);
    const id2 = await season.create(admin, { name: name2, sortOrder: 9002 });
    madeSeasons.push(id2);

    const before = (await getSeasons(admin)).filter((s) => s.id === id1 || s.id === id2);
    expect(before.map((s) => ({ id: s.id, name: s.name, sort_order: s.sort_order }))).toEqual([
      { id: id1, name: name1, sort_order: 9001 },
      { id: id2, name: name2, sort_order: 9002 },
    ]);

    await season.rename(admin, id1, `  ${renamed}  `);
    await season.move(admin, id2, true);

    const after = (await getSeasons(admin)).filter((s) => s.id === id1 || s.id === id2);
    expect(after.map((s) => ({ id: s.id, name: s.name }))).toEqual([
      { id: id2, name: name2 },
      { id: id1, name: renamed },
    ]);

    await season.remove(admin, id1);
    await season.remove(admin, id2);
    expect((await getSeasons(admin)).filter((s) => s.id === id1 || s.id === id2)).toEqual([]);
  });

  test("validates blank names, duplicate names, sortOrder bounds, and unknown ids", async () => {
    const existing = await fx.season("Taken");

    await expect(season.create(admin, { name: "   " })).rejects.toMatchObject({ key: "errors.nameRequired" });
    await expect(season.create(admin, { name: existing.name })).rejects.toMatchObject({ key: "errors.seasonNameTaken" });
    await expect(season.create(admin, { name: uniqueName("BadOrder"), sortOrder: "abc" })).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(season.create(admin, { name: uniqueName("HugeOrder"), sortOrder: 40_000 })).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });

    await expect(season.rename(admin, existing.id, "  ")).rejects.toMatchObject({ key: "errors.nameRequired" });
    await expect(season.rename(admin, 2 ** 52, uniqueName("Ghost"))).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(season.move(admin, 2 ** 52, true)).rejects.toMatchObject({ key: "errors.invalidSelection" });
    await expect(season.remove(admin, 2 ** 52)).rejects.toMatchObject({ key: "errors.invalidSelection" });
  });

  test("denies non-admin staff via RLS", async () => {
    const existing = await fx.season("AdminOnly");

    await expect(season.create(staff, { name: uniqueName("Denied") })).rejects.toMatchObject({
      key: "errors.forbidden",
    });
    // UPDATE/DELETE RLS filters the row out (0 rows returned -> invalidSelection) without mutating it.
    await expect(season.rename(staff, existing.id, uniqueName("DeniedRename"))).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(season.remove(staff, existing.id)).rejects.toMatchObject({ key: "errors.invalidSelection" });
    expect((await getSeasons(admin)).find((s) => s.id === existing.id)?.name).toBe(existing.name);
  });
});
