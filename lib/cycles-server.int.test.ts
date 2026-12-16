// Core Cycles server data module (lib/cycles-server.ts) through its public interface against the
// local Supabase stack as signed-in admin, staff, active Student, inactive Student, unlinked
// student-role, and pending Users so RLS and GiST exclusion constraints apply for real.
//
// Uses isolated far-future dates in 2099 and cleans up every created Cycle in afterEach/afterAll
// so tests never collide on cycles_no_overlap or alter "today"'s active Cycle.
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { list, currentForDay, add, update, remove } from "@/lib/cycles-server";

const fx = setupFixtures();
const createdIds: number[] = [];

let admin: UserClient;
let staff: UserClient;
let student: UserClient;
let inactiveStudent: UserClient;
let unlinkedStudent: UserClient;
let pending: UserClient;

beforeAll(async () => {
  const [adminUser, staffUser, activeS, inactiveS, unlinkedUser, pendingUser] = await Promise.all([
    fx.facilityAdmin(),
    fx.staff(),
    fx.student({ firstName: "Ada", lastName: "Cycle" }),
    fx.student({ firstName: "Dormant", lastName: "Cycle" }),
    fx.studentAccount((await fx.student({ firstName: "Temp", lastName: "Unlink" })).id), // replaced below
    fx.pendingUser(),
  ]);
  // Create a true unlinked student-role user via profile update, and deactivate inactiveS after linking.
  const inactiveAccount = await fx.studentAccount(inactiveS.id);
  const { error: deactErr } = await fx.db.from("students").update({ is_active: false }).eq("id", inactiveS.id);
  if (deactErr) throw new Error(deactErr.message);

  const { error: unlinkErr } = await fx.db
    .from("profiles")
    .update({ student_id: null })
    .eq("id", unlinkedUser.id);
  if (unlinkErr) throw new Error(unlinkErr.message);

  const activeAccount = await fx.studentAccount(activeS.id);

  [admin, staff, student, inactiveStudent, unlinkedStudent, pending] = await Promise.all([
    signIn(adminUser),
    signIn(staffUser),
    signIn(activeAccount),
    signIn(inactiveAccount),
    signIn(unlinkedUser),
    signIn(pendingUser),
  ]);
});

afterEach(async () => {
  if (createdIds.length > 0) {
    const ids = createdIds.splice(0, createdIds.length);
    const { error } = await fx.db.from("cycles").delete().in("id", ids);
    if (error) throw new Error(`Cycle cleanup failed: ${error.message}`);
  }
});

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

describe("list and currentForDay", () => {
  test("admin, staff, and active linked Student read Cycles ordered chronologically, while pending, unlinked, and inactive accounts see none", async () => {
    const feb = await add(admin, form({ first_day: "2099-02-01", last_day: "2099-02-28" }));
    const jan = await add(admin, { firstDay: "2099-01-05", lastDay: "2099-01-31" });
    const single = await add(admin, { firstDay: "2099-03-15", lastDay: "2099-03-15" });
    createdIds.push(feb.id, jan.id, single.id);

    const ids = new Set([jan.id, feb.id, single.id]);
    expect((await list(admin)).filter((c) => ids.has(c.id))).toEqual([jan, feb, single]);
    expect((await list(staff)).filter((c) => ids.has(c.id))).toEqual([jan, feb, single]);
    expect((await list(student)).filter((c) => ids.has(c.id))).toEqual([jan, feb, single]);

    expect(await list(pending)).toEqual([]);
    expect(await list(unlinkedStudent)).toEqual([]);
    expect(await list(inactiveStudent)).toEqual([]);
  });

  test("currentForDay resolves inclusive boundaries, single-day Cycles, and gaps, and returns null to blocked roles", async () => {
    const jan = await add(admin, { firstDay: "2099-04-05", lastDay: "2099-04-25" });
    const single = await add(admin, { firstDay: "2099-04-28", lastDay: "2099-04-28" });
    createdIds.push(jan.id, single.id);

    expect(await currentForDay(staff, "2099-04-04")).toBeNull();
    expect(await currentForDay(staff, "2099-04-05")).toEqual(jan);
    expect(await currentForDay(student, "2099-04-15")).toEqual(jan);
    expect(await currentForDay(student, "2099-04-25")).toEqual(jan);
    expect(await currentForDay(staff, "2099-04-26")).toBeNull(); // gap day
    expect(await currentForDay(student, "2099-04-28")).toEqual(single);
    expect(await currentForDay(staff, "2099-04-29")).toBeNull();

    expect(await currentForDay(pending, "2099-04-15")).toBeNull();
    expect(await currentForDay(unlinkedStudent, "2099-04-15")).toBeNull();
    expect(await currentForDay(inactiveStudent, "2099-04-15")).toBeNull();
  });
});

describe("admin CRUD, constraints, and role enforcement", () => {
  test("admin adds, edits in place without self-collision, and deletes a Cycle", async () => {
    const created = await add(admin, form({ first_day: "2099-05-05", last_day: "2099-05-20" }));
    createdIds.push(created.id);
    expect(created).toMatchObject({ firstDay: "2099-05-05", lastDay: "2099-05-20" });

    // Extend both ends across its own previous days (must not self-collide on GiST exclusion).
    const updated = await update(admin, created.id, form({ first_day: "2099-05-01", last_day: "2099-05-25" }));
    expect(updated).toEqual({ id: created.id, firstDay: "2099-05-01", lastDay: "2099-05-25" });

    await remove(admin, created.id);
    expect(await currentForDay(staff, "2099-05-10")).toBeNull();
    await expect(remove(admin, created.id)).rejects.toMatchObject({ key: "errors.cycleGone" });
  });

  test("rejects inverted day order and overlapping Cycles on insert and update", async () => {
    const first = await add(admin, { firstDay: "2099-06-01", lastDay: "2099-06-15" });
    const second = await add(admin, { firstDay: "2099-06-20", lastDay: "2099-06-30" });
    createdIds.push(first.id, second.id);

    await expect(add(admin, form({ first_day: "2099-07-10", last_day: "2099-07-09" }))).rejects.toMatchObject({
      key: "errors.cycleOrder",
    });
    await expect(update(admin, first.id, { firstDay: "2099-06-10", lastDay: "2099-06-09" })).rejects.toMatchObject({
      key: "errors.cycleOrder",
    });

    // Overlapping existing cycle (including touching boundary day).
    await expect(add(admin, { firstDay: "2099-06-15", lastDay: "2099-06-18" })).rejects.toMatchObject({
      key: "errors.cycleOverlap",
    });
    await expect(add(admin, { firstDay: "2099-06-10", lastDay: "2099-06-25" })).rejects.toMatchObject({
      key: "errors.cycleOverlap",
    });
    await expect(update(admin, first.id, { firstDay: "2099-06-01", lastDay: "2099-06-20" })).rejects.toMatchObject({
      key: "errors.cycleOverlap",
    });

    // Adjacent day (2099-06-16 .. 2099-06-19) succeeds cleanly.
    const middle = await add(admin, { firstDay: "2099-06-16", lastDay: "2099-06-19" });
    createdIds.push(middle.id);
    expect(middle).toMatchObject({ firstDay: "2099-06-16", lastDay: "2099-06-19" });
  });

  test("rejects add, update, and remove from non-admin staff, active Student accounts, and pending Users", async () => {
    const existing = await fx.cycle("2099-08-01", "2099-08-15");
    createdIds.push(existing.id);

    for (const caller of [staff, student, pending]) {
      await expect(add(caller, { firstDay: "2099-09-01", lastDay: "2099-09-10" })).rejects.toMatchObject({
        key: "errors.forbidden",
      });
      await expect(update(caller, existing.id, { firstDay: "2099-08-02", lastDay: "2099-08-14" })).rejects.toMatchObject({
        key: "errors.cycleGone",
      });
      await expect(remove(caller, existing.id)).rejects.toMatchObject({ key: "errors.cycleGone" });
    }

    expect(await currentForDay(admin, "2099-08-05")).toEqual({
      id: existing.id,
      firstDay: "2099-08-01",
      lastDay: "2099-08-15",
    });
  });
});
