import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createAuthUser, setupFixtures, signIn, uniqueName, waitingAs, type TestUser, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { FACILITY_CODE_RE } from "@/lib/facility-code";
import { GENERATED_PUBLIC_ID } from "@/lib/supabase";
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
  await fx.db.from("profiles").update({ facility_id: null }).in("facility_id", createdFacilityIds).throwOnError();
  await fx.db.from("duty_types").delete().in("facility_id", createdFacilityIds).throwOnError();
  await fx.db.from("duty_areas").delete().in("facility_id", createdFacilityIds).throwOnError();
  await fx.db.from("facilities").delete().in("id", createdFacilityIds).throwOnError();
});

describe("System console DAL access control & operational denial", () => {
  test("non-system_admin callers are rejected with errors.forbidden", async () => {
    for (const client of [fadminA, staffA, studentA, pendingA]) {
      await expectUserError(listFacilities(client), "errors.forbidden");
      await expectUserError(getFacilityByPublicId(client, facA.public_id), "errors.forbidden");
      await expectUserError(createFacility(client, { name: "Blocked House" }), "errors.forbidden");
      await expectUserError(
        createFacility(client, { name: "Blocked Copy", sourceFacilityId: facA.id }),
        "errors.forbidden",
      );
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
    await expectUserError(createFacility(sysAdmin1, { name: "   " }), "errors.nameRequired");
    await expectUserError(
      createFacility(sysAdmin1, { name: "Bad Id", sourceFacilityId: 0 }),
      "errors.invalidSelection",
    );
    await expectUserError(
      createFacility(sysAdmin1, { name: "Missing Source", sourceFacilityId: 99999999 }),
      "errors.facilityNotFound",
    );

    const name = uniqueName("Cedar House");
    const created = await createFacility(sysAdmin1, { name: `  ${name}  ` });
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

  test("createFacility copies starting catalogs/settings atomically without operational data and keeps Facilities independent", async () => {
    const sourceFac = await fx.facility({ name: uniqueName("Source Boarding"), isActive: true });

    const srcStu = await fx.student({ firstName: "Mira", lastName: "Source", facilityId: sourceFac.id });
    const srcStaffUser = await fx.staff(sourceFac.id);
    const srcGroup = await fx.group("Study Group", [srcStu.id], sourceFac.id);
    const srcClub = await fx.club("Chess Club", [srcStu.id], sourceFac.id);
    const srcCycle = await fx.cycle("2026-09-01", "2026-12-20", sourceFac.id);

    // Schedules: enable holiday_mode + uni_plans_expected_from, rename/recolour system locations, add custom location & operational rows.
    await fx.db
      .from("schedules_settings")
      .update({ holiday_mode: true, uni_plans_expected_from: "2026-09-01" })
      .eq("facility_id", sourceFac.id)
      .throwOnError();

    const srcFacLoc = (await fx.systemLocation("facility", sourceFac.id)).id;
    const srcUniLoc = (await fx.systemLocation("uni", sourceFac.id)).id;
    await fx.db.from("locations").update({ name: "North Wing", color: "#112233" }).eq("id", srcFacLoc).throwOnError();
    await fx.db.from("locations").update({ name: "Technical Uni", color: "#445566" }).eq("id", srcUniLoc).throwOnError();
    const customLocA = await fx.location("Infirmary", sourceFac.id);
    const customLocB = await fx.location("Study Hall", sourceFac.id);
    await fx.db.from("locations").update({ color: "#778899" }).eq("id", customLocA.id).throwOnError();
    await fx.db.from("locations").update({ color: "#223344" }).eq("id", customLocB.id).throwOnError();

    await fx.holidayPeriod("2026-10-15", "2026-10-20", "Midterm Break", sourceFac.id);
    await fx.uniEntry(srcStu.id, { weekday: 1, start: "09:00", end: "11:00", title: "Math" });
    await fx.groupEntry(srcGroup.id, { weekday: 2, start: "14:00", end: "16:00", locationId: customLocB.id, title: "Prep" });
    await fx.groupEntry(srcClub.id, { weekday: 3, start: "17:00", end: "18:00", locationId: customLocB.id, title: "Chess" });
    await fx.groupPlanArchive(srcGroup.id, {
      name: "Archived Plan",
      entries: [{ weekday: 2, start: "14:00", end: "16:00", locationId: customLocB.id, title: "Prep" }],
    });
    await fx.exception(srcStu.id, {
      startsAt: "2026-06-01T10:00:00+02:00",
      endsAt: "2026-06-01T12:00:00+02:00",
      locationId: customLocA.id,
      title: "Doctor",
    });
    await fx.db
      .from("uni_plan_submissions")
      .insert({ facility_id: sourceFac.id, student_id: srcStu.id, public_id: GENERATED_PUBLIC_ID, status: "pending" })
      .throwOnError();

    // Attendance: custom rate bands, ordered titles, customised seeded marks + active & retired marks + mark links + roll calls.
    await fx.db.from("attendance_settings").update({ yellow_from: 65, green_from: 85 }).eq("facility_id", sourceFac.id).throwOnError();
    const { data: titleEvening } = await fx.db
      .from("roll_call_titles")
      .insert({ facility_id: sourceFac.id, name: "Evening", position: 2 })
      .select()
      .single()
      .throwOnError();
    const { data: titleMorning } = await fx.db
      .from("roll_call_titles")
      .insert({ facility_id: sourceFac.id, name: "Morning", position: 1 })
      .select()
      .single()
      .throwOnError();
    await fx.db
      .from("roll_call_titles")
      .insert({
        facility_id: sourceFac.id,
        name: "Retired Title",
        position: 3,
        retired_at: new Date().toISOString(),
      })
      .throwOnError();

    const { present: srcPresent, absent: srcAbsent, excused: srcExcused } = await fx.seededMarks(sourceFac.id);
    await fx.db.from("roll_call_marks").update({ name: "Here", code: "h", color: "#15803d" }).eq("id", srcPresent.id).throwOnError();
    await fx.db.from("roll_call_marks").update({ name: "Away", code: "aw", color: "#b91c1c" }).eq("id", srcAbsent.id).throwOnError();
    await fx.db
      .from("roll_call_marks")
      .update({ name: "Approved", code: "ap", color: "#b45309", weight: 50, position: 3 })
      .eq("id", srcExcused.id)
      .throwOnError();

    const { data: activeMark } = await fx.db
      .from("roll_call_marks")
      .insert({ facility_id: sourceFac.id, name: "Late", code: "l", color: "#eab308", weight: 75, position: 4 })
      .select("id")
      .single()
      .throwOnError();
    const { data: retiredMark } = await fx.db
      .from("roll_call_marks")
      .insert({
        facility_id: sourceFac.id,
        name: "Retired Mark",
        code: "rm",
        color: "#6b7280",
        weight: 25,
        position: 5,
        retired_at: new Date().toISOString(),
      })
      .select("id")
      .single()
      .throwOnError();

    await fx.db
      .from("roll_call_mark_locations")
      .insert([
        { facility_id: sourceFac.id, mark_id: srcExcused.id, location_id: customLocA.id },
        { facility_id: sourceFac.id, mark_id: activeMark.id, location_id: srcUniLoc },
        { facility_id: sourceFac.id, mark_id: retiredMark.id, location_id: customLocB.id },
      ])
      .throwOnError();

    const { data: srcRc } = await fx.db
      .from("roll_calls")
      .insert({
        facility_id: sourceFac.id,
        title_id: titleMorning.id,
        public_id: GENERATED_PUBLIC_ID,
        scope_kind: "everyone",
        scope_label: "Everyone",
      })
      .select("id")
      .single()
      .throwOnError();
    await fx.db
      .from("roll_call_students")
      .insert({ facility_id: sourceFac.id, roll_call_id: srcRc.id, student_id: srcStu.id, mark_id: srcPresent.id })
      .throwOnError();

    // Duties: rename & move default area to pos 2, add custom area at pos 1, active + retired duty types, draft plan + assignment.
    const { data: srcDefArea } = await fx.db
      .from("duty_areas")
      .select("id")
      .eq("facility_id", sourceFac.id)
      .eq("is_default", true)
      .single()
      .throwOnError();
    await fx.db.from("duty_areas").update({ name: "Shared Spaces", position: 2 }).eq("id", srcDefArea.id).throwOnError();
    const { data: srcKitchenArea } = await fx.db
      .from("duty_areas")
      .insert({ facility_id: sourceFac.id, name: "Kitchen", position: 1, is_default: false })
      .select("id")
      .single()
      .throwOnError();

    const { data: srcDishDuty } = await fx.db
      .from("duty_types")
      .insert({ facility_id: sourceFac.id, area_id: srcKitchenArea.id, name: "Dishes", code: "DS", description: "Wash pots", position: 1 })
      .select("id")
      .single()
      .throwOnError();
    await fx.db
      .from("duty_types")
      .insert({ facility_id: sourceFac.id, area_id: srcDefArea.id, name: "Hallway", code: "HW", description: null, position: 1 })
      .throwOnError();
    await fx.db
      .from("duty_types")
      .insert({
        facility_id: sourceFac.id,
        area_id: srcKitchenArea.id,
        name: "Retired Chore",
        code: "RC",
        description: "Old",
        position: 2,
        retired_at: new Date().toISOString(),
      })
      .throwOnError();

    const { data: srcPlan } = await fx.db
      .from("duty_plans")
      .insert({ facility_id: sourceFac.id, public_id: GENERATED_PUBLIC_ID, status: "draft", title: "Source Draft" })
      .select("id")
      .single()
      .throwOnError();
    await fx.db
      .from("duty_assignments")
      .insert({ facility_id: sourceFac.id, duty_plan_id: srcPlan.id, duty_type_id: srcDishDuty.id, student_id: srcStu.id })
      .throwOnError();

    // Core announcements & notifications
    await fx.db
      .from("announcements")
      .insert({ facility_id: sourceFac.id, audience_type: "everyone", title: "Notice", body: "Text" })
      .throwOnError();
    await fx.db
      .from("notifications")
      .insert({ facility_id: sourceFac.id, user_id: srcStaffUser.id, module: "core", kind: "announcement", link: "/" })
      .throwOnError();

    // Also test copying from an inactive Facility works.
    await setFacilityActive(sysAdmin1, sourceFac.id, false);
    const copiedName = uniqueName("Target Boarding");
    const targetFac = await createFacility(sysAdmin1, { name: `  ${copiedName}  `, sourceFacilityId: sourceFac.id });
    createdFacilityIds.push(targetFac.id);
    expect(targetFac.name).toBe(copiedName);
    expect(targetFac.isActive).toBe(true);
    expect(targetFac.joinCode).not.toBe(sourceFac.join_code);
    expect(titleEvening.id).toBeGreaterThan(0);

    // Verify Schedules copy + fresh settings.
    const { data: dstSchedSettings } = await fx.db
      .from("schedules_settings")
      .select("holiday_mode, uni_plans_expected_from")
      .eq("facility_id", targetFac.id)
      .single()
      .throwOnError();
    expect(dstSchedSettings).toEqual({ holiday_mode: false, uni_plans_expected_from: null });

    const { data: dstLocations } = await fx.db
      .from("locations")
      .select("id, name, color, role")
      .eq("facility_id", targetFac.id)
      .order("id")
      .throwOnError();
    // Copied in the source's order. Seeding adds both system locations in one statement, in either order.
    const systemLocations = [
      { id: srcFacLoc, name: "North Wing", color: "#112233", role: "facility" },
      { id: srcUniLoc, name: "Technical Uni", color: "#445566", role: "uni" },
    ].sort((a, b) => a.id - b.id);
    expect(dstLocations.map(({ name, color, role }) => ({ name, color, role }))).toEqual([
      ...systemLocations.map(({ name, color, role }) => ({ name, color, role })),
      { name: customLocA.name, color: "#778899", role: null },
      { name: customLocB.name, color: "#223344", role: null },
    ]);
    const dstLocByName = new Map(dstLocations.map((l) => [l.name, l.id]));

    // Verify Attendance copy: rate bands, titles order, active marks only, re-wired mark links.
    const { data: dstAttSettings } = await fx.db
      .from("attendance_settings")
      .select("yellow_from, green_from")
      .eq("facility_id", targetFac.id)
      .single()
      .throwOnError();
    expect(dstAttSettings).toEqual({ yellow_from: 65, green_from: 85 });

    const { data: dstTitles } = await fx.db
      .from("roll_call_titles")
      .select("name, position, retired_at")
      .eq("facility_id", targetFac.id)
      .order("position")
      .throwOnError();
    expect(dstTitles).toEqual([
      { name: "Morning", position: 1, retired_at: null },
      { name: "Evening", position: 2, retired_at: null },
    ]);

    const { data: dstMarks } = await fx.db
      .from("roll_call_marks")
      .select("id, key, name, code, color, weight, position, retired_at")
      .eq("facility_id", targetFac.id)
      .order("position")
      .throwOnError();
    expect(dstMarks.map(({ key, name, code, color, weight, position, retired_at }) => ({ key, name, code, color, weight, position, retired_at }))).toEqual([
      { key: "present", name: "Here", code: "h", color: "#15803d", weight: 100, position: 1, retired_at: null },
      { key: "absent", name: "Away", code: "aw", color: "#b91c1c", weight: 0, position: 2, retired_at: null },
      { key: "excused", name: "Approved", code: "ap", color: "#b45309", weight: 50, position: 3, retired_at: null },
      { key: null, name: "Late", code: "l", color: "#eab308", weight: 75, position: 4, retired_at: null },
    ]);
    const dstMarkByCode = new Map(dstMarks.map((m) => [m.code, m.id]));

    const { data: dstLinks } = await fx.db
      .from("roll_call_mark_locations")
      .select("mark_id, location_id")
      .eq("facility_id", targetFac.id)
      .order("id")
      .throwOnError();
    expect(dstLinks).toEqual([
      { mark_id: dstMarkByCode.get("ap"), location_id: dstLocByName.get(customLocA.name) },
      { mark_id: dstMarkByCode.get("l"), location_id: dstLocByName.get("Technical Uni") },
    ]);

    // Verify Duties copy: areas in order with preserved is_default, active duty types mapped to new areas, retired excluded.
    const { data: dstAreas } = await fx.db
      .from("duty_areas")
      .select("id, name, position, is_default")
      .eq("facility_id", targetFac.id)
      .order("position")
      .throwOnError();
    expect(dstAreas.map(({ name, position, is_default }) => ({ name, position, is_default }))).toEqual([
      { name: "Kitchen", position: 1, is_default: false },
      { name: "Shared Spaces", position: 2, is_default: true },
    ]);
    const dstAreaByName = new Map(dstAreas.map((a) => [a.name, a.id]));

    const { data: dstDutyTypes } = await fx.db
      .from("duty_types")
      .select("id, area_id, name, code, description, position, retired_at")
      .eq("facility_id", targetFac.id)
      // Positions count per area, so both types are at 1.
      .order("area_id")
      .order("position")
      .throwOnError();
    expect(dstDutyTypes.map(({ area_id, name, code, description, position, retired_at }) => ({ area_id, name, code, description, position, retired_at }))).toEqual([
      { area_id: dstAreaByName.get("Kitchen"), name: "Dishes", code: "DS", description: "Wash pots", position: 1, retired_at: null },
      { area_id: dstAreaByName.get("Shared Spaces"), name: "Hallway", code: "HW", description: null, position: 1, retired_at: null },
    ]);

    // Verify zero operational / personal data copied across Core & all Modules.
    const operationalCounts = await Promise.all([
      fx.db.from("students").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("groups").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("cycles").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("holiday_periods").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("student_schedule_entries").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("group_schedule_entries").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("group_plan_archives").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("student_exceptions").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("uni_plan_submissions").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("roll_calls").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("roll_call_students").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("duty_plans").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("duty_assignments").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("announcements").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("notifications").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
      fx.db.from("profiles").select("id", { count: "exact", head: true }).eq("facility_id", targetFac.id),
    ]);
    expect(operationalCounts.map((r) => r.count)).toEqual(new Array(operationalCounts.length).fill(0));
    expect(srcCycle.id).toBeGreaterThan(0);

    // Post-creation independence: editing/deleting copied catalog items in target or source has zero effect on the other.
    await fx.db.from("locations").delete().eq("id", dstLocByName.get(customLocB.name)!).throwOnError();
    await fx.db.from("roll_call_marks").update({ name: "Target Late" }).eq("id", dstMarkByCode.get("l")!).throwOnError();
    await fx.db.from("duty_types").delete().eq("id", dstDutyTypes[0].id).throwOnError();
    await fx.db.from("roll_call_titles").update({ name: "Source Morning Edited" }).eq("id", titleMorning.id).throwOnError();

    const [srcLocCheck, srcMarkCheck, srcDutyCheck, dstTitleCheck] = await Promise.all([
      fx.db.from("locations").select("name").eq("id", customLocB.id).single().throwOnError(),
      fx.db.from("roll_call_marks").select("name").eq("id", activeMark.id).single().throwOnError(),
      fx.db.from("duty_types").select("name").eq("id", srcDishDuty.id).single().throwOnError(),
      fx.db.from("roll_call_titles").select("name").eq("facility_id", targetFac.id).eq("position", 1).single().throwOnError(),
    ]);
    expect(srcLocCheck.data.name).toBe(customLocB.name);
    expect(srcMarkCheck.data.name).toBe("Late");
    expect(srcDutyCheck.data.name).toBe("Dishes");
    expect(dstTitleCheck.data.name).toBe("Morning");
  });

  test("rename, deactivate/reactivate, and code regeneration work without losing Facility data", async () => {
    const created = await createFacility(sysAdmin1, { name: uniqueName("Willow House") });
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
    expect(await joinFacilityByCode(joiner, created.joinCode, waitingAs(joinerUser))).toEqual({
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

    const secondJoinerUser = await fx.unassignedPendingUser();
    const secondJoiner = await signIn(secondJoinerUser);
    await expectUserError(joinFacilityByCode(secondJoiner, created.joinCode, waitingAs(secondJoinerUser)), "errors.invalidFacilityCode");
    expect(await joinFacilityByCode(secondJoiner, newCode, waitingAs(secondJoinerUser))).toEqual({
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
    const { id: doomedId } = await createAuthUser(fx.db, "Doomed Pending");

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
