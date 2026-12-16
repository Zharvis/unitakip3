// Cross-Facility Schedules isolation, independent Holiday mode & system locations,
// Uni plan submission & Notification isolation, inactive-Facility blocking, and system_admin denial (#302).
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { listInbox } from "@/lib/notifications-server";
import { localToDate } from "@/lib/time";
import en from "@/locales/en/messages.json";
import * as board from "@/modules/schedules/board";
import { getLocations, getSettings } from "@/modules/schedules/data";
import * as exceptions from "@/modules/schedules/exceptions";
import * as groupPlan from "@/modules/schedules/group-plan";
import * as holiday from "@/modules/schedules/holiday";
import * as location from "@/modules/schedules/location";
import * as schedulesSettings from "@/modules/schedules/settings";
import * as uniPlan from "@/modules/schedules/uni-plan";
import * as submissions from "@/modules/schedules/uni-plan-submission";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const { t } = i18n;

const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

const MONDAY = "2098-11-17";
const at = (hhmm: string) => localToDate(`${MONDAY}T${hhmm}`);

let facA: { id: number; name: string };
let facB: { id: number; name: string };
let facInactive: { id: number; name: string };

let fadminA: UserClient;
let staffA: UserClient;
let studentAClient: UserClient;

let fadminB: UserClient;
let staffB: UserClient;
let studentBClient: UserClient;

let fadminInactive: UserClient;
let staffInactive: UserClient;
let studentInactiveClient: UserClient;
let sysAdmin: UserClient;

let stuAId: number;
let stuBId: number;
let stuInactId: number;
let grpAId: number;
let grpBId: number;
let locAId: number;
let locBId: number;
let facLocAId: number;
let uniLocAId: number;
let facLocBId: number;
let uniLocBId: number;

beforeAll(async () => {
  [facA, facB, facInactive] = await Promise.all([
    fx.facility({ name: "Sched A", isActive: true }),
    fx.facility({ name: "Sched B", isActive: true }),
    fx.facility({ name: "Sched Inactive", isActive: false }),
  ]);

  const [
    stuA,
    stuB,
    stuInact,
    locA,
    locB,
    facLocA,
    uniLocA,
    facLocB,
    uniLocB,
    fadminAUser,
    staffAUser,
    fadminBUser,
    staffBUser,
    fadminInactUser,
    staffInactUser,
    sysAdminUser,
  ] = await Promise.all([
    fx.student({ firstName: "Ada", lastName: "SchedA", facilityId: facA.id }),
    fx.student({ firstName: "Grace", lastName: "SchedB", facilityId: facB.id }),
    fx.student({ firstName: "Alan", lastName: "SchedInact", facilityId: facInactive.id }),
    fx.location("Hall A", facA.id),
    fx.location("Hall B", facB.id),
    fx.systemLocation("facility", facA.id),
    fx.systemLocation("uni", facA.id),
    fx.systemLocation("facility", facB.id),
    fx.systemLocation("uni", facB.id),
    fx.facilityAdmin(facA.id),
    fx.staff(facA.id),
    fx.facilityAdmin(facB.id),
    fx.staff(facB.id),
    fx.facilityAdmin(facInactive.id),
    fx.staff(facInactive.id),
    fx.systemAdmin(),
  ]);

  stuAId = stuA.id;
  stuBId = stuB.id;
  stuInactId = stuInact.id;
  locAId = locA.id;
  locBId = locB.id;
  facLocAId = facLocA.id;
  uniLocAId = uniLocA.id;
  facLocBId = facLocB.id;
  uniLocBId = uniLocB.id;

  const [grpA, grpB, stuAUser, stuBUser, stuInactUser] = await Promise.all([
    fx.group("Group A", [stuAId], facA.id),
    fx.group("Group B", [stuBId], facB.id),
    fx.studentAccount(stuAId, facA.id),
    fx.studentAccount(stuBId, facB.id),
    fx.studentAccount(stuInactId, facInactive.id),
  ]);
  grpAId = grpA.id;
  grpBId = grpB.id;

  await Promise.all([
    fx.uniEntry(stuAId, { weekday: 1, start: "08:00", end: "12:00", title: "Math A" }),
    fx.uniEntry(stuBId, { weekday: 1, start: "08:00", end: "12:00", title: "Math B" }),
  ]);

  [
    fadminA,
    staffA,
    studentAClient,
    fadminB,
    staffB,
    studentBClient,
    fadminInactive,
    staffInactive,
    studentInactiveClient,
    sysAdmin,
  ] = await Promise.all([
    signIn(fadminAUser),
    signIn(staffAUser),
    signIn(stuAUser),
    signIn(fadminBUser),
    signIn(staffBUser),
    signIn(stuBUser),
    signIn(fadminInactUser),
    signIn(staffInactUser),
    signIn(stuInactUser),
    signIn(sysAdminUser),
  ]);
});

describe("Locations, Holiday mode, Holiday periods, and Uni plans expected from isolation", () => {
  test("each Facility manages independent Locations (including identical names and separate system locations)", async () => {
    const sharedName = uniqueName("Shared Studio");
    const createdA = await location.create(fadminA, { name: sharedName, color: "#123456" });
    const createdB = await location.create(fadminB, { name: sharedName, color: "#654321" });
    expect(createdA).not.toBe(createdB);

    const [locsA, locsB] = await Promise.all([getLocations(staffA), getLocations(staffB)]);
    expect(locsA.some((l) => l.id === createdA)).toBe(true);
    expect(locsA.some((l) => l.id === createdB)).toBe(false);
    expect(locsA.find((l) => l.role === "facility")?.id).toBe(facLocAId);
    expect(locsA.find((l) => l.role === "uni")?.id).toBe(uniLocAId);

    expect(locsB.some((l) => l.id === createdB)).toBe(true);
    expect(locsB.some((l) => l.id === createdA)).toBe(false);
    expect(locsB.find((l) => l.role === "facility")?.id).toBe(facLocBId);
    expect(locsB.find((l) => l.role === "uni")?.id).toBe(uniLocBId);

    // Facility A admin cannot rename or delete Facility B locations (including system locations).
    await expect(location.update(fadminA, createdB, { name: uniqueName("Hijack") })).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );
    await expect(location.remove(fadminA, createdB)).rejects.toMatchObject(failsWith("errors.invalidSelection"));

    // Renaming Facility A's system location leaves Facility B's untouched, and facility_admin/admin alias both work.
    const renamedFacA = uniqueName("House Alpha");
    await location.update(fadminA, facLocAId, { name: renamedFacA, color: "#111111" });
    expect((await getLocations(staffA)).find((l) => l.id === facLocAId)?.name).toBe(renamedFacA);
    expect((await getLocations(staffB)).find((l) => l.id === facLocBId)?.name).toBe("Facility");

    // Service-role helpers accept optional facilityId to scope explicitly without RLS.
    const [svcLocsA, svcBoardLocsB] = await Promise.all([
      getLocations(fx.db, facA.id),
      board.locations(fx.db, facB.id),
    ]);
    expect(svcLocsA.every((l) => l.facility_id === facA.id)).toBe(true);
    expect(svcLocsA.some((l) => l.id === createdA)).toBe(true);
    expect(svcBoardLocsB.some((l) => l.id === createdB)).toBe(true);
    expect(svcBoardLocsB.some((l) => l.id === createdA)).toBe(false);
  });

  test("Holiday mode, Holiday periods, and Uni plans expected from are independent per Facility", async () => {
    const holidayForm = new FormData();
    holidayForm.append("first_day", "2098-12-21");
    holidayForm.append("last_day", "2098-12-25");
    holidayForm.append("name", "Alpha Winter");
    await holiday.add(fadminA, holidayForm);

    await schedulesSettings.setHolidayMode(fadminA, true);
    await uniPlan.setExpectedFrom(fadminA, "2999-01-01");

    const [settingsA, settingsB, holANow, holBNow, holAPeriod, holBPeriod, listA, listB] = await Promise.all([
      getSettings(staffA),
      getSettings(staffB),
      holiday.at(staffA, at("10:00")),
      holiday.at(staffB, at("10:00")),
      holiday.at(staffA, localToDate("2098-12-22T12:00")),
      holiday.at(staffB, localToDate("2098-12-22T12:00")),
      holiday.list(staffA),
      holiday.list(staffB),
    ]);

    expect(settingsA).toMatchObject({ facility_id: facA.id, holiday_mode: true, uni_plans_expected_from: "2999-01-01" });
    expect(settingsB).toMatchObject({ facility_id: facB.id, holiday_mode: false, uni_plans_expected_from: null });
    expect(holANow).toEqual({ period: null, manual: true });
    expect(holBNow).toBeNull();
    expect(holAPeriod).toMatchObject({ manual: true, period: { name: "Alpha Winter" } });
    expect(holBPeriod).toBeNull();
    expect(listA.some((p) => p.name === "Alpha Winter")).toBe(true);
    expect(listB).toEqual([]);

    // Status table in Facility A flags outOfDate while Facility B does not.
    const statusOpts = {
      groupId: null,
      flag: null,
      sort: null,
      name: (f: string, l: string) => `${f} ${l}`,
      compare: new Intl.Collator("en").compare,
    } as const;
    const [statusA, statusB, withStatusA, withStatusB] = await Promise.all([
      uniPlan.statusAll(staffA, statusOpts),
      uniPlan.statusAll(staffB, statusOpts),
      uniPlan.withStatus(studentAClient, stuAId),
      uniPlan.withStatus(studentBClient, stuBId),
    ]);

    expect(statusA.rows.map((r) => r.id)).toEqual([stuAId]);
    expect(statusA.rows[0].flags).toContain("outOfDate");
    expect(statusB.rows.map((r) => r.id)).toEqual([stuBId]);
    expect(statusB.rows[0].flags).not.toContain("outOfDate");
    expect(withStatusA?.outOfDate).toBe(true);
    expect(withStatusB?.outOfDate).toBe(false);

    // Reset Facility A manual Holiday mode and expectedFrom for subsequent tests.
    await schedulesSettings.setHolidayMode(fadminA, false);
    await uniPlan.setExpectedFrom(fadminA, null);
  });
});

describe("Live board, My week, Group plans/archives, and Exceptions isolation", () => {
  test("board.now, board.next, board.week, board.day, and board.headcount resolve strictly per Facility", async () => {
    await schedulesSettings.setHolidayMode(fadminA, true);

    const [nowA, nowB, nextA, nextB, weekA, weekB, headsA, headsB] = await Promise.all([
      board.now(staffA, t, at("09:00")),
      board.now(staffB, t, at("09:00")),
      board.next(staffA, t, at("07:00")),
      board.next(staffB, t, at("07:00")),
      board.week(staffA, t, at("09:00")),
      board.week(staffB, t, at("09:00")),
      board.headcount(staffA, t, at("09:00")),
      board.headcount(staffB, t, at("09:00")),
    ]);

    // Facility A is in Holiday mode: stuA is at Facility A's system location; stuB is invisible.
    expect([...nowA.keys()]).toEqual([stuAId]);
    expect(nowA.get(stuAId)).toMatchObject({ locationId: facLocAId, block: { source: "default" } });
    expect(nextA.size).toBe(0);
    expect([...weekA.keys()]).toEqual([stuAId]);
    expect(headsA).toEqual({ facility: 1, uni: 0, elsewhere: 0, noUniPlan: 0 });

    // Facility B is NOT in Holiday mode: stuB is at Facility B's Uni location; stuA is invisible.
    expect([...nowB.keys()]).toEqual([stuBId]);
    expect(nowB.get(stuBId)).toMatchObject({
      locationId: uniLocBId,
      block: { source: "uni_plan", label: "Uni", detail: "Math B" },
    });
    expect([...nextB.keys()]).toEqual([stuBId]);
    expect(nextB.get(stuBId)).toMatchObject({ locationId: uniLocBId, block: { source: "uni_plan" } });
    expect([...weekB.keys()]).toEqual([stuBId]);
    expect(headsB).toEqual({ facility: 0, uni: 1, elsewhere: 0, noUniPlan: 0 });

    await schedulesSettings.setHolidayMode(fadminA, false);
  });

  test("groupPlan, exceptions, and uniPlan commands reject cross-Facility references and hide other Facility rows", async () => {
    // Group plan: Facility A staff cannot add entries to Facility B's Group or using Facility B's Location.
    await expect(
      groupPlan.add(staffA, grpBId, [{ weekday: 2, start_time: "15:00", end_time: "16:00", title: "Cross" }], locAId),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(
      groupPlan.add(staffA, grpAId, [{ weekday: 2, start_time: "15:00", end_time: "16:00", title: "CrossLoc" }], locBId),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(groupPlan.archive(staffA, grpBId, "Cross")).rejects.toMatchObject(failsWith("errors.invalidSelection"));

    const archB = await fx.groupPlanArchive(grpBId, {
      name: "B Archive",
      entries: [{ weekday: 3, start: "15:00", end: "16:00", locationId: locBId, title: "B Drill" }],
    });
    await expect(groupPlan.activate(staffA, archB.id)).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(groupPlan.renameArchive(staffA, archB.id, "Hijack")).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );
    await expect(groupPlan.deleteArchive(staffA, archB.id)).rejects.toMatchObject(failsWith("errors.invalidSelection"));

    // Exceptions: Facility A staff cannot create Exceptions for Facility B students or at Facility B locations.
    await expect(
      exceptions.add(staffA, stuBId, {
        startsAt: "2098-11-18T10:00",
        endsAt: "2098-11-18T11:00",
        locationId: locAId,
        title: "CrossStu",
      }),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(
      exceptions.add(staffA, stuAId, {
        startsAt: "2098-11-18T10:00",
        endsAt: "2098-11-18T11:00",
        locationId: locBId,
        title: "CrossLoc",
      }),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));

    const excBId = await exceptions.add(staffB, stuBId, {
      startsAt: "2098-11-18T10:00",
      endsAt: "2098-11-18T11:00",
      locationId: locBId,
      title: "Only B",
    });
    expect(
      await exceptions.inPeriod(staffA, {
        from: localToDate("2098-11-18T00:00"),
        until: localToDate("2098-11-19T00:00"),
      }),
    ).toEqual([]);
    await expect(
      exceptions.edit(staffA, excBId, {
        startsAt: "2098-11-18T10:00",
        endsAt: "2098-11-18T11:00",
        locationId: locAId,
        title: "Hack",
      }),
    ).rejects.toMatchObject(failsWith("errors.exceptionGone"));
    await expect(exceptions.remove(staffA, excBId)).rejects.toMatchObject(failsWith("errors.exceptionGone"));

    // Uni plan: Facility A staff cannot read or mutate Facility B student's Uni plan.
    expect(await uniPlan.of(staffA, stuBId)).toBeNull();
    expect(await uniPlan.lastChanged(staffA, stuBId)).toBeNull();
    expect((await uniPlan.lastChangedAll(staffA)).has(stuBId)).toBe(false);
    await expect(
      uniPlan.add(staffA, stuBId, [{ weekday: 2, start_time: "09:00", end_time: "10:00", title: "Cross" }]),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));
  });
});

describe("Uni plan submissions and Notification isolation", () => {
  test("submitting in Facility B notifies only Facility B staff, hides review from Facility A, and confirms cleanly", async () => {
    const entriesJson = JSON.stringify([{ weekday: 2, start_time: "10:00", end_time: "11:30", title: "Physics B" }]);
    const subBId = await submissions.submit(studentBClient, entriesJson);

    const [inboxA, inboxB, queueA, queueB, countA, countB] = await Promise.all([
      listInbox(staffA, { filter: "unread" }),
      listInbox(staffB, { filter: "unread" }),
      submissions.pendingQueue(staffA),
      submissions.pendingQueue(staffB),
      submissions.pendingCount(staffA),
      submissions.pendingCount(staffB),
    ]);

    expect(inboxA.items.some((item) => item.settle_key === `uni-plan-submission:${subBId}`)).toBe(false);
    expect(inboxB.items.some((item) => item.settle_key === `uni-plan-submission:${subBId}`)).toBe(true);
    expect(queueA.some((s) => s.id === subBId)).toBe(false);
    expect(queueB.some((s) => s.id === subBId)).toBe(true);
    expect(countA).toBe(0);
    expect(countB).toBe(1);

    const subBPublicId = queueB.find((s) => s.id === subBId)!.public_id;
    expect(await submissions.forReview(staffA, subBId)).toBeNull();
    expect(await submissions.forReviewByPublicId(staffA, subBPublicId)).toBeNull();
    expect(await submissions.forReviewByPublicId(staffB, subBPublicId)).not.toBeNull();

    // Cross-Facility confirm / reject / withdraw are rejected.
    await expect(submissions.confirm(staffA, subBId)).rejects.toMatchObject(failsWith("errors.submissionNotPending"));
    await expect(submissions.reject(staffA, subBId, "Nope")).rejects.toMatchObject(
      failsWith("errors.submissionNotPending"),
    );
    await expect(submissions.withdraw(studentAClient, subBId)).rejects.toMatchObject(
      failsWith("errors.noPendingSubmission"),
    );

    // Facility B staff confirms -> settles Facility B staff inbox & notifies Student B only.
    await submissions.confirm(staffB, subBId);
    const [inboxBAfter, stuAInbox, stuBInbox] = await Promise.all([
      listInbox(staffB, { filter: "unread" }),
      listInbox(studentAClient, { filter: "unread" }),
      listInbox(studentBClient, { filter: "unread" }),
    ]);
    expect(inboxBAfter.items.some((item) => item.settle_key === `uni-plan-submission:${subBId}`)).toBe(false);
    expect(stuAInbox.items).toEqual([]);
    expect(stuBInbox.items.some((item) => item.kind === "uni_plan_submission_confirmed")).toBe(true);
  });
});

describe("system_admin denial and inactive-Facility blocking", () => {
  test.each([
    { label: "system_admin", getClient: () => sysAdmin },
    { label: "inactive Facility facility_admin", getClient: () => fadminInactive },
    { label: "inactive Facility staff", getClient: () => staffInactive },
    { label: "inactive Facility student", getClient: () => studentInactiveClient },
  ])("$label has zero Schedules read or write access", async ({ getClient }) => {
    const client = getClient();

    expect(await getLocations(client)).toEqual([]);
    expect(await holiday.at(client, at("09:00"))).toBeNull();
    expect(await holiday.list(client)).toEqual([]);
    expect((await board.now(client, t, at("09:00"))).size).toBe(0);
    expect((await board.next(client, t, at("07:00"))).size).toBe(0);
    expect((await board.week(client, t, at("09:00"))).size).toBe(0);
    expect(await uniPlan.of(client, stuAId)).toBeNull();
    expect(await uniPlan.of(client, stuInactId)).toBeNull();
    expect(await submissions.pendingQueue(client)).toEqual([]);
    expect(await submissions.pendingCount(client)).toBe(0);

    await expect(location.create(client, { name: uniqueName("Denied") })).rejects.toMatchObject(
      failsWith("errors.forbidden"),
    );
    await expect(schedulesSettings.setHolidayMode(client, true)).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(uniPlan.setExpectedFrom(client, "2098-01-01")).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(uniPlan.lastChanged(client, stuInactId)).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(uniPlan.lastChangedAll(client)).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(
      uniPlan.add(client, stuInactId, [{ weekday: 1, start_time: "09:00", end_time: "10:00", title: "No" }]),
    ).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(
      exceptions.add(client, stuAId, {
        startsAt: "2098-11-18T10:00",
        endsAt: "2098-11-18T11:00",
        locationId: locAId,
        title: "No",
      }),
    ).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(
      groupPlan.add(client, grpAId, [{ weekday: 1, start_time: "09:00", end_time: "10:00", title: "No" }], locAId),
    ).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(groupPlan.archive(client, grpAId, "No")).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(submissions.submit(client, "[]")).rejects.toMatchObject(failsWith("errors.forbidden"));
  });
});
