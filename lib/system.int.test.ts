import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { setupFixtures, signIn, uniqueName, type TestUser, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { FACILITY_CODE_RE } from "@/lib/facility-code";
import { joinFacilityByCode } from "@/lib/waiting-room";
import {
  createFacility,
  deleteUnassignedPendingUser,
  getFacilityByPublicId,
  listAdminsAndUnassigned,
  listFacilities,
  listFacilityUsers,
  regenerateFacilityCode,
  renameFacility,
  setFacilityActive,
  setFacilityUserRole,
  setSystemAdminRole,
} from "@/lib/system";

const fx = setupFixtures();
const createdFacilityIds: number[] = [];

let sysAdmin1User: TestUser;
let sysAdmin1: UserClient;
let fadminA: UserClient;
let staffA: UserClient;
let studentA: UserClient;
let pendingAUser: TestUser;
let pendingA: UserClient;
let facA: { id: number; public_id: string; name: string; join_code: string };

async function expectUserError(promise: Promise<unknown>, key: UserError["key"]) {
  let caught: unknown;
  try {
    await promise;
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(UserError);
  expect((caught as UserError).key).toBe(key);
}

beforeAll(async () => {
  facA = await fx.facility({ name: "System Test Fac A", isActive: true });
  const stuA = await fx.student({ firstName: "Sys", lastName: "Student", facilityId: facA.id });

  const [saUser, faUser, stUser, stuAccUser, pUser] = await Promise.all([
    fx.systemAdmin(),
    fx.facilityAdmin(facA.id),
    fx.staff(facA.id),
    fx.studentAccount(stuA.id, facA.id),
    fx.pendingUser(facA.id),
  ]);

  sysAdmin1User = saUser;
  pendingAUser = pUser;

  [sysAdmin1, fadminA, staffA, studentA, pendingA] = await Promise.all([
    signIn(saUser),
    signIn(faUser),
    signIn(stUser),
    signIn(stuAccUser),
    signIn(pUser),
  ]);
});

afterAll(async () => {
  if (createdFacilityIds.length === 0) return;
  await fx.db.from("locations").delete().in("facility_id", createdFacilityIds);
  await fx.db.from("roll_call_marks").delete().in("facility_id", createdFacilityIds);
  await fx.db.from("duty_areas").delete().in("facility_id", createdFacilityIds);
  await fx.db.from("facilities").delete().in("id", createdFacilityIds);
});

describe("System console DAL access control & operational denial", () => {
  test("non-system_admin callers are rejected with errors.forbidden", async () => {
    for (const client of [fadminA, staffA, studentA, pendingA]) {
      await expectUserError(listFacilities(client), "errors.forbidden");
      await expectUserError(getFacilityByPublicId(client, facA.public_id), "errors.forbidden");
      await expectUserError(createFacility(client, "Blocked House"), "errors.forbidden");
      await expectUserError(renameFacility(client, facA.id, "Hack"), "errors.forbidden");
      await expectUserError(setFacilityActive(client, facA.id, false), "errors.forbidden");
      await expectUserError(regenerateFacilityCode(client, facA.id), "errors.forbidden");
      await expectUserError(listFacilityUsers(client, facA.id), "errors.forbidden");
      await expectUserError(setFacilityUserRole(client, facA.id, pendingAUser.id, "promote_admin"), "errors.forbidden");
      await expectUserError(listAdminsAndUnassigned(client), "errors.forbidden");
      await expectUserError(setSystemAdminRole(client, pendingAUser.id, true), "errors.forbidden");
      await expectUserError(deleteUnassignedPendingUser(client, pendingAUser.id), "errors.forbidden");
    }
  });

  test("system_admin has zero operational Module table access", async () => {
    const [locs, schedSettings, marks, attSettings, dutyAreas, dutyPlans] = await Promise.all([
      sysAdmin1.from("locations").select("id"),
      sysAdmin1.from("schedules_settings").select("facility_id"),
      sysAdmin1.from("roll_call_marks").select("id"),
      sysAdmin1.from("attendance_settings").select("facility_id"),
      sysAdmin1.from("duty_areas").select("id"),
      sysAdmin1.from("duty_plans").select("id"),
    ]);

    expect(locs.data ?? []).toEqual([]);
    expect(schedSettings.data ?? []).toEqual([]);
    expect(marks.data ?? []).toEqual([]);
    expect(attSettings.data ?? []).toEqual([]);
    expect(dutyAreas.data ?? []).toEqual([]);
    expect(dutyPlans.data ?? []).toEqual([]);

    const { error: insertLocErr } = await sysAdmin1
      .from("locations")
      .insert({ facility_id: facA.id, name: "Forbidden", color: "#000000" });
    expect(insertLocErr?.code).toBe("42501");
  });
});

describe("System console Facility lifecycle & atomic default seeding", () => {
  test("createFacility trims name, returns Facility metadata, and atomically seeds all Core & Module defaults", async () => {
    await expectUserError(createFacility(sysAdmin1, "   "), "errors.nameRequired");

    const name = uniqueName("Cedar House");
    const created = await createFacility(sysAdmin1, `  ${name}  `);
    createdFacilityIds.push(created.id);

    expect(created.name).toBe(name);
    expect(created.publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    expect(created.joinCode).toMatch(FACILITY_CODE_RE);
    expect(created.isActive).toBe(true);

    // Verify all minimum system invariants are seeded atomically via service-role client.
    const [appSettings, schedSettings, locations, attSettings, marks, dutyAreas] = await Promise.all([
      fx.db.from("app_settings").select("*").eq("facility_id", created.id).single(),
      fx.db.from("schedules_settings").select("*").eq("facility_id", created.id).single(),
      fx.db.from("locations").select("name, role").eq("facility_id", created.id).order("role"),
      fx.db.from("attendance_settings").select("*").eq("facility_id", created.id).single(),
      fx.db.from("roll_call_marks").select("key, name, code, weight").eq("facility_id", created.id).order("position"),
      fx.db.from("duty_areas").select("name, is_default").eq("facility_id", created.id),
    ]);

    expect(appSettings.error).toBeNull();
    expect(appSettings.data?.facility_id).toBe(created.id);

    expect(schedSettings.error).toBeNull();
    expect(schedSettings.data?.holiday_mode).toBe(false);
    expect(schedSettings.data?.uni_plans_expected_from).toBeNull();

    expect(locations.error).toBeNull();
    expect(locations.data).toEqual([
      { name: "Facility", role: "facility" },
      { name: "Uni", role: "uni" },
    ]);

    expect(attSettings.error).toBeNull();
    expect(attSettings.data?.yellow_from).toBe(75);
    expect(attSettings.data?.green_from).toBe(90);

    expect(marks.error).toBeNull();
    expect(marks.data?.map((m) => m.key)).toEqual(["present", "absent", "excused"]);

    expect(dutyAreas.error).toBeNull();
    expect(dutyAreas.data).toEqual([{ name: "General", is_default: true }]);

    // List and getByPublicId find it; malformed/missing publicId returns null.
    const all = await listFacilities(sysAdmin1);
    expect(all.some((f) => f.id === created.id && f.joinCode === created.joinCode)).toBe(true);
    expect(await getFacilityByPublicId(sysAdmin1, created.publicId)).toEqual(created);
    expect(await getFacilityByPublicId(sysAdmin1, "not-valid-id")).toBeNull();
    expect(await getFacilityByPublicId(sysAdmin1, "zzzzzz")).toBeNull();
  });

  test("rename, deactivate/reactivate, and code regeneration work without losing Facility data", async () => {
    const created = await createFacility(sysAdmin1, uniqueName("Willow House"));
    createdFacilityIds.push(created.id);

    const renamed = uniqueName("Willow North");
    await expectUserError(renameFacility(sysAdmin1, created.id, "  "), "errors.nameRequired");
    await expectUserError(renameFacility(sysAdmin1, 99999999, "Ghost"), "errors.facilityNotFound");
    await renameFacility(sysAdmin1, created.id, `  ${renamed}  `);

    const afterRename = await getFacilityByPublicId(sysAdmin1, created.publicId);
    expect(afterRename?.name).toBe(renamed);

    // Attach a pending user via the initial join code.
    const joinerUser = await fx.unassignedPendingUser();
    const joiner = await signIn(joinerUser);
    expect(await joinFacilityByCode(joiner, created.joinCode)).toEqual({
      facilityId: created.id,
      facilityName: renamed,
    });

    // Deactivate preserves attached user; reactivate restores active state.
    await setFacilityActive(sysAdmin1, created.id, false);
    expect((await getFacilityByPublicId(sysAdmin1, created.publicId))?.isActive).toBe(false);
    const usersWhileInactive = await listFacilityUsers(sysAdmin1, created.id);
    expect(usersWhileInactive.some((u) => u.id === joinerUser.id)).toBe(true);

    await setFacilityActive(sysAdmin1, created.id, true);
    expect((await getFacilityByPublicId(sysAdmin1, created.publicId))?.isActive).toBe(true);

    // Regenerate Facility code: invalidates old code, works for new joiner, preserves existing joiner.
    const newCode = await regenerateFacilityCode(sysAdmin1, created.id);
    expect(newCode).toMatch(FACILITY_CODE_RE);
    expect(newCode).not.toBe(created.joinCode);

    const secondJoiner = await fx.unassignedPendingUser().then(signIn);
    await expectUserError(joinFacilityByCode(secondJoiner, created.joinCode), "errors.invalidFacilityCode");
    expect(await joinFacilityByCode(secondJoiner, newCode)).toEqual({
      facilityId: created.id,
      facilityName: renamed,
    });
  });
});

describe("System console Facility user recovery & System admin management", () => {
  test("Facility users list exposes only id, fullName, email, role and supports promote, sole-admin demote, and pending removal", async () => {
    const fac = await fx.facility({ name: "Recovery Fac", isActive: true });
    const stu = await fx.student({ firstName: "Link", lastName: "Student", facilityId: fac.id });
    const [soleAdmin, staffUser, pendingUser, stuAccount] = await Promise.all([
      fx.facilityAdmin(fac.id),
      fx.staff(fac.id),
      fx.pendingUser(fac.id),
      fx.studentAccount(stu.id, fac.id),
    ]);

    const users = await listFacilityUsers(sysAdmin1, fac.id);
    expect(users).toHaveLength(4);
    for (const u of users) {
      expect(Object.keys(u).sort()).toEqual(["email", "fullName", "id", "role"]);
    }
    const soleRow = users.find((u) => u.id === soleAdmin.id);
    expect(soleRow?.email).toBe(soleAdmin.email);
    expect(soleRow?.role).toBe("facility_admin");

    // Cannot promote a student directly or remove non-pending.
    await expectUserError(setFacilityUserRole(sysAdmin1, fac.id, stuAccount.id, "promote_admin"), "errors.invalidFacilityUserAction");
    await expectUserError(setFacilityUserRole(sysAdmin1, fac.id, staffUser.id, "remove_pending"), "errors.invalidFacilityUserAction");

    // Sole facility_admin can be demoted to staff for recovery!
    await setFacilityUserRole(sysAdmin1, fac.id, soleAdmin.id, "demote_to_staff");
    let updated = await listFacilityUsers(sysAdmin1, fac.id);
    expect(updated.find((u) => u.id === soleAdmin.id)?.role).toBe("staff");

    // Promote pending to facility_admin, then demote sole admin to pending, then remove pending from Facility.
    await setFacilityUserRole(sysAdmin1, fac.id, pendingUser.id, "promote_admin");
    updated = await listFacilityUsers(sysAdmin1, fac.id);
    expect(updated.find((u) => u.id === pendingUser.id)?.role).toBe("facility_admin");

    await setFacilityUserRole(sysAdmin1, fac.id, pendingUser.id, "demote_to_pending");
    await setFacilityUserRole(sysAdmin1, fac.id, pendingUser.id, "remove_pending");
    updated = await listFacilityUsers(sysAdmin1, fac.id);
    expect(updated.some((u) => u.id === pendingUser.id)).toBe(false);

    // Removed user stays unassigned pending with intact auth account.
    const { unassignedPending } = await listAdminsAndUnassigned(sysAdmin1);
    expect(unassignedPending.some((u) => u.id === pendingUser.id && u.role === "pending")).toBe(true);
  });

  test("System admins can promote unassigned pending, demote another system_admin, enforce self/last guards, and delete unassigned pending", async () => {
    const [unassignedA, attachedPending] = await Promise.all([
      fx.unassignedPendingUser(),
      fx.pendingUser(facA.id),
    ]);
    // Create the doomed user directly so fx afterAll doesn't try to delete it after the RPC erases it.
    const doomedRes = await fx.db.auth.admin.createUser({
      email: `doomed-${randomUUID()}@example.test`,
      password: randomUUID(),
      email_confirm: true,
      user_metadata: { full_name: "Doomed Pending" },
    });
    expect(doomedRes.error).toBeNull();
    const doomedId = doomedRes.data.user!.id;

    const initial = await listAdminsAndUnassigned(sysAdmin1);
    expect(initial.admins.some((a) => a.id === sysAdmin1User.id)).toBe(true);
    expect(initial.unassignedPending.some((u) => u.id === unassignedA.id)).toBe(true);
    expect(initial.unassignedPending.some((u) => u.id === attachedPending.id)).toBe(false);

    // When only 1 system_admin exists globally, demoting self hits last-system-admin guard.
    if (initial.admins.length === 1) {
      await expectUserError(
        setSystemAdminRole(sysAdmin1, sysAdmin1User.id, false, sysAdmin1User.id),
        "errors.lastSystemAdmin",
      );
    }

    // Cannot promote Facility-attached pending to system_admin.
    await expectUserError(setSystemAdminRole(sysAdmin1, attachedPending.id, true), "errors.invalidFacilityUserAction");

    // Promote unassignedA -> system_admin.
    await setSystemAdminRole(sysAdmin1, unassignedA.id, true, sysAdmin1User.id);
    const withTwo = await listAdminsAndUnassigned(sysAdmin1);
    expect(withTwo.admins.some((a) => a.id === unassignedA.id && a.role === "system_admin")).toBe(true);
    expect(withTwo.unassignedPending.some((u) => u.id === unassignedA.id)).toBe(false);

    // Self-demotion blocked with errors.ownSystemAdminRole when >= 2 system_admins exist.
    await expectUserError(
      setSystemAdminRole(sysAdmin1, sysAdmin1User.id, false, sysAdmin1User.id),
      "errors.ownSystemAdminRole",
    );

    // Demote unassignedA back to unassigned pending.
    await setSystemAdminRole(sysAdmin1, unassignedA.id, false, sysAdmin1User.id);
    const afterDemote = await listAdminsAndUnassigned(sysAdmin1);
    expect(afterDemote.admins.some((a) => a.id === unassignedA.id)).toBe(false);
    expect(afterDemote.unassignedPending.some((u) => u.id === unassignedA.id)).toBe(true);

    // Cannot delete Facility-attached or non-pending users.
    await expectUserError(deleteUnassignedPendingUser(sysAdmin1, attachedPending.id), "errors.userNotUnassignedPending");
    await expectUserError(deleteUnassignedPendingUser(sysAdmin1, sysAdmin1User.id), "errors.userNotUnassignedPending");

    // Delete unassignedDoomed permanently.
    await deleteUnassignedPendingUser(sysAdmin1, doomedId);
    const afterDelete = await listAdminsAndUnassigned(sysAdmin1);
    expect(afterDelete.unassignedPending.some((u) => u.id === doomedId)).toBe(false);
    const { data: authUser } = await fx.db.auth.admin.getUserById(doomedId);
    expect(authUser.user).toBeNull();
  });
});
