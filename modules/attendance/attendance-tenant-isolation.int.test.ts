// Cross-Facility Attendance isolation, independent Rate bands, titles, marks, Mark links,
// Roll calls, Roll call takers (with server-side Block snapshots), Prefilled marks, Report rates,
// My attendance, inactive-Facility blocking, and system_admin denial (#303).
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueMarkCode, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey, localToDate } from "@/lib/time";
import en from "@/locales/en/messages.json";
import { attention } from "@/modules/attendance/attention";
import { homeRates } from "@/modules/attendance/home-rates";
import * as lists from "@/modules/attendance/lists";
import { myAttendance, myRollCalls } from "@/modules/attendance/my-attendance";
import { rateCells } from "@/modules/attendance/rate-cells";
import * as report from "@/modules/attendance/report";
import * as rollCalls from "@/modules/attendance/roll-calls";
import * as workingOn from "@/modules/attendance/working-on";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const { t } = i18n;

const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

let facA: { id: number; name: string };
let facB: { id: number; name: string };
let facInactive: { id: number; name: string };

let fadminA: UserClient;
let staffA: UserClient;
let takerA: UserClient;
let studentAClient: UserClient;

let fadminB: UserClient;
let staffB: UserClient;
let takerB: UserClient;
let studentBClient: UserClient;

let fadminInactive: UserClient;
let staffInactive: UserClient;
let takerInactive: UserClient;
let studentInactiveClient: UserClient;
let sysAdmin: UserClient;

let stuAId: number;
let stuA2Id: number;
let stuBId: number;
let stuB2Id: number;
let stuInactId: number;
let grpAId: number;
let grpBId: number;
let locAId: number;
let locBId: number;
let marksA: Awaited<ReturnType<typeof fx.seededMarks>>;
let marksB: Awaited<ReturnType<typeof fx.seededMarks>>;

beforeAll(async () => {
  [facA, facB, facInactive] = await Promise.all([
    fx.facility({ name: "Att A", isActive: true }),
    fx.facility({ name: "Att B", isActive: true }),
    fx.facility({ name: "Att Inactive", isActive: false }),
  ]);

  const [
    stuA,
    stuA2,
    stuB,
    stuB2,
    stuInact,
    stuTakerInact,
    locA,
    locB,
    mA,
    mB,
    fadminAUser,
    staffAUser,
    fadminBUser,
    staffBUser,
    fadminInactUser,
    staffInactUser,
    sysAdminUser,
  ] = await Promise.all([
    fx.student({ firstName: "Ada", lastName: "AttA", facilityId: facA.id }),
    fx.student({ firstName: "Ben", lastName: "AttA", facilityId: facA.id }),
    fx.student({ firstName: "Grace", lastName: "AttB", facilityId: facB.id }),
    fx.student({ firstName: "Taker", lastName: "AttB", facilityId: facB.id }),
    fx.student({ firstName: "Alan", lastName: "AttInact", facilityId: facInactive.id }),
    fx.student({ firstName: "Taker", lastName: "AttInact", facilityId: facInactive.id }),
    fx.location("Home A", facA.id),
    fx.location("Home B", facB.id),
    fx.seededMarks(facA.id),
    fx.seededMarks(facB.id),
    fx.facilityAdmin(facA.id),
    fx.staff(facA.id),
    fx.facilityAdmin(facB.id),
    fx.staff(facB.id),
    fx.facilityAdmin(facInactive.id),
    fx.staff(facInactive.id),
    fx.systemAdmin(),
  ]);

  stuAId = stuA.id;
  stuA2Id = stuA2.id;
  stuBId = stuB.id;
  stuB2Id = stuB2.id;
  stuInactId = stuInact.id;
  locAId = locA.id;
  locBId = locB.id;
  marksA = mA;
  marksB = mB;

  const [grpA, grpB, stuAUser, stuBUser, takerAUser, takerBUser, stuInactUser, takerInactUser] = await Promise.all([
    fx.group("Group A", [stuAId], facA.id),
    fx.group("Group B", [stuBId], facB.id),
    fx.studentAccount(stuAId, facA.id),
    fx.studentAccount(stuBId, facB.id),
    fx.rollCallTaker(stuA2Id, facA.id),
    fx.rollCallTaker(stuB2Id, facB.id),
    fx.studentAccount(stuInactId, facInactive.id),
    fx.rollCallTaker(stuTakerInact.id, facInactive.id),
  ]);
  grpAId = grpA.id;
  grpBId = grpB.id;

  [
    fadminA,
    staffA,
    takerA,
    studentAClient,
    fadminB,
    staffB,
    takerB,
    studentBClient,
    fadminInactive,
    staffInactive,
    takerInactive,
    studentInactiveClient,
    sysAdmin,
  ] = await Promise.all([
    signIn(fadminAUser),
    signIn(staffAUser),
    signIn(takerAUser),
    signIn(stuAUser),
    signIn(fadminBUser),
    signIn(staffBUser),
    signIn(takerBUser),
    signIn(stuBUser),
    signIn(fadminInactUser),
    signIn(staffInactUser),
    signIn(takerInactUser),
    signIn(stuInactUser),
    signIn(sysAdminUser),
  ]);
});

describe("Attendance settings, titles, marks, and Mark links isolation", () => {
  test("each Facility has independent Rate band levels, titles, marks, codes, weights, and Mark links", async () => {
    const sharedTitle = uniqueName("Evening");
    const sharedMark = uniqueName("Trip");
    const sharedCode = uniqueMarkCode();

    const [titleAId, titleBId, markAId, markBId] = await Promise.all([
      lists.addTitle(fadminA, { name: sharedTitle }),
      lists.addTitle(fadminB, { name: sharedTitle }),
      lists.addMark(fadminA, { name: sharedMark, color: "#0891b2", code: sharedCode }),
      lists.addMark(fadminB, { name: sharedMark, color: "#7c3aed", code: sharedCode }),
    ]);

    await lists.updateMark(fadminA, markAId, {
      name: sharedMark,
      color: "#0891b2",
      code: sharedCode,
      weight: 50,
      locationIds: [locAId],
    });
    await lists.setRateLevels(fadminA, { lower: 60, upper: 80 });

    const [settingsA, settingsB] = await Promise.all([lists.settings(staffA), lists.settings(staffB)]);
    expect(settingsA.levels).toEqual({ lower: 60, upper: 80 });
    expect(settingsB.levels).toEqual({ lower: 75, upper: 90 });

    expect(settingsA.titles.map((e) => e.id)).toContain(titleAId);
    expect(settingsA.titles.map((e) => e.id)).not.toContain(titleBId);
    expect(settingsB.titles.map((e) => e.id)).toContain(titleBId);
    expect(settingsB.titles.map((e) => e.id)).not.toContain(titleAId);

    const markAInA = settingsA.marks.find((m) => m.id === markAId);
    const markBInB = settingsB.marks.find((m) => m.id === markBId);
    expect(markAInA).toMatchObject({ weight: 50, locationIds: [locAId] });
    expect(markBInB).toMatchObject({ weight: null, locationIds: [] });
    expect(settingsA.marks.some((m) => m.id === markBId || m.id === marksB.present.id)).toBe(false);

    // Cross-Facility mutations are rejected as invalidSelection.
    await expect(lists.updateTitle(fadminA, titleBId, { name: uniqueName("Hijack") })).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );
    await expect(lists.moveTitle(fadminA, titleBId, true)).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(lists.deleteTitle(fadminA, titleBId)).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(lists.moveMark(fadminA, markBId, true)).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(lists.deleteMark(fadminA, markBId)).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(
      lists.updateMark(fadminA, markBId, { name: uniqueName("Hijack"), color: "#111111", code: uniqueMarkCode() }),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(
      lists.updateMark(fadminA, markAId, {
        name: sharedMark,
        color: "#0891b2",
        code: sharedCode,
        locationIds: [locBId],
      }),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));

    // Restore default Rate band levels in Facility A for subsequent tests.
    await lists.setRateLevels(fadminA, { lower: 75, upper: 90 });
    await lists.updateMark(fadminA, markAId, { name: sharedMark, color: "#0891b2", code: sharedCode, locationIds: [] });
  });
});

describe("Roll calls, Roll call takers, Prefilled marks, Report, and My attendance isolation", () => {
  test("Roll calls, takers (with server-side Blocks), Prefilled marks, attention, Report, Home rates, and My attendance are isolated per Facility", async () => {
    const [titleA, titleB, excMarkA, excMarkB] = await Promise.all([
      fx.rollCallTitle("Morning A", { facilityId: facA.id }),
      fx.rollCallTitle("Morning B", { facilityId: facB.id }),
      fx.rollCallMark("Home A", { facilityId: facA.id }),
      fx.rollCallMark("Home B", { facilityId: facB.id }),
    ]);

    await Promise.all([
      lists.updateMark(fadminA, excMarkA.id, {
        name: excMarkA.name,
        color: excMarkA.color,
        code: excMarkA.code,
        weight: 100,
        locationIds: [locAId],
      }),
      lists.updateMark(fadminB, excMarkB.id, {
        name: excMarkB.name,
        color: excMarkB.color,
        code: excMarkB.code,
        weight: 0,
        locationIds: [locBId],
      }),
    ]);

    const now = new Date();
    const excWindow = {
      startsAt: new Date(now.getTime() - 30 * 60_000).toISOString(),
      endsAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
    };
    await Promise.all([
      fx.exception(stuAId, { ...excWindow, locationId: locAId, title: "At Home A" }),
      fx.exception(stuBId, { ...excWindow, locationId: locBId, title: "At Home B" }),
    ]);

    // Taker A candidates & groups see only Facility A.
    const [candsA, grpsA, candsB, grpsB] = await Promise.all([
      rollCalls.activeStudents(takerA),
      rollCalls.groups(takerA),
      rollCalls.activeStudents(takerB),
      rollCalls.groups(takerB),
    ]);
    expect(candsA.map((c) => c.id).sort()).toEqual([stuAId, stuA2Id].sort());
    expect(grpsA.map((g) => g.id)).toEqual([grpAId]);
    expect(candsB.map((c) => c.id).sort()).toEqual([stuBId, stuB2Id].sort());
    expect(grpsB.map((g) => g.id)).toEqual([grpBId]);

    // Taker A starts an open Roll call with blocksFrom: fx.db -> server resolves Facility A's board & prefills excMarkA!
    const rcTakerA = await rollCalls.start(takerA, t, {
      titleId: titleA.id,
      scope: { kind: "selection" },
      studentIds: [stuAId, stuA2Id],
      at: now,
      blocksFrom: fx.db,
    });
    const rcAAsStaff = await rollCalls.read(staffA, rcTakerA.id);
    expect(rcAAsStaff).not.toBeNull();
    const stuARow = rcAAsStaff!.students.find((s) => s.studentId === stuAId)!;
    expect(stuARow).toMatchObject({
      markId: excMarkA.id,
      prefilled: true,
      block: { label: "At Home A", source: "exception" },
    });

    // Staff B cannot read, copy, edit, or delete Facility A's Roll call, nor learn or join who is Working on it.
    await Promise.all([workingOn.record(takerA, rcTakerA.id), workingOn.record(staffB, rcTakerA.id)]);
    expect((await workingOn.read(staffA, [rcTakerA.id])).get(rcTakerA.id)?.length).toBe(1);
    expect(await workingOn.read(staffB, [rcTakerA.id])).toEqual(new Map());
    expect(await rollCalls.read(staffB, rcTakerA.id)).toBeNull();
    expect(await rollCalls.readByPublicId(staffB, rcTakerA.publicId)).toBeNull();
    await expect(rollCalls.setTitle(staffB, rcTakerA.id, titleB.id)).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );
    await expect(rollCalls.setMark(staffB, rcTakerA.id, stuAId, marksB.present.id)).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );
    await expect(rollCalls.copy(staffB, t, rcTakerA.id, { titleId: titleB.id })).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(rollCalls.remove(staffB, rcTakerA.id)).rejects.toMatchObject(failsWith("errors.invalidSelection"));

    // Staff A cannot start a Roll call with Facility B's title or Facility B's student or Facility B's location scope.
    await expect(
      rollCalls.start(staffA, t, { titleId: titleB.id, scope: { kind: "selection" }, studentIds: [stuAId] }),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(
      rollCalls.start(staffA, t, { titleId: titleA.id, scope: { kind: "selection" }, studentIds: [stuBId] }),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(rollCalls.scopeStudents(staffA, { kind: "location", id: locBId })).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );

    // Facility B starts its own open Roll call (so Facility B attention = 1, Facility A attention = 1).
    const rcB = await rollCalls.start(staffB, t, {
      titleId: titleB.id,
      scope: { kind: "selection" },
      studentIds: [stuBId],
      at: now,
    });
    const [attA, attB] = await Promise.all([attention(staffA, i18n), attention(staffB, i18n)]);
    expect(attA).toHaveLength(1);
    expect(attA[0].count).toBe(1);
    expect(attB).toHaveLength(1);
    expect(attB[0].count).toBe(1);

    // Save both Roll calls (A: stuA has prefilled excMarkA (100%), stuA2 absent (0%); B: stuB prefilled excMarkB (0%)).
    await rollCalls.setMark(takerA, rcTakerA.id, stuA2Id, marksA.absent.id);
    await rollCalls.save(takerA, rcTakerA.id);
    await rollCalls.save(staffB, rcB.id);

    // Cross-Facility batch edit must fail without modifying anything.
    await expect(
      rollCalls.batchSetMarks(staffA, [
        { rollCallId: rcB.id, studentId: stuBId, expectedMarkId: excMarkB.id, markId: marksB.present.id },
      ]),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(
      rollCalls.batchSetMarks(staffA, [
        { rollCallId: rcTakerA.id, studentId: stuAId, expectedMarkId: excMarkA.id, markId: marksB.present.id },
      ]),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));

    // Report, rateCells, and homeRates are isolated per Facility.
    const todayKey = localDayKey(now);
    const period = { from: todayKey, to: todayKey };
    const [reportA, reportB, cellsA, cellsB, homeA, homeB] = await Promise.all([
      report.read(staffA, i18n, { from: todayKey, to: todayKey }),
      report.read(staffB, i18n, { from: todayKey, to: todayKey }),
      rateCells(staffA, period),
      rateCells(staffB, period),
      homeRates(staffA, now),
      homeRates(staffB, now),
    ]);

    expect(reportA.rows.map((r) => r.studentId).sort()).toEqual([stuAId, stuA2Id].sort());
    expect(reportB.rows.map((r) => r.studentId)).toEqual([stuBId]);
    expect(cellsA!.rollCalls.map((r) => r.id)).toEqual([rcTakerA.id]);
    expect(cellsB!.rollCalls.map((r) => r.id)).toEqual([rcB.id]);
    expect(homeA!.today.percent).toBe(50);
    expect(homeB!.today.percent).toBe(0);

    // My attendance per Student account: stuA sees only rcTakerA (100%), stuB sees only rcB (0%).
    await lists.setRateLevels(fadminA, { lower: 60, upper: 80 });
    const [myA, myB, myRcA, myRcB] = await Promise.all([
      myAttendance(studentAClient, { now }),
      myAttendance(studentBClient, { now }),
      myRollCalls(studentAClient),
      myRollCalls(studentBClient),
    ]);
    expect(myA.levels).toEqual({ lower: 60, upper: 80 });
    expect(myA.rate?.percent).toBe(100);
    expect(myA.rollCalls.map((r) => r.rollCallId)).toEqual([rcTakerA.id]);
    expect(myRcA.map((r) => r.rollCallId)).toEqual([rcTakerA.id]);

    expect(myB.levels).toEqual({ lower: 75, upper: 90 });
    expect(myB.rate?.percent).toBe(0);
    expect(myB.rollCalls.map((r) => r.rollCallId)).toEqual([rcB.id]);
    expect(myRcB.map((r) => r.rollCallId)).toEqual([rcB.id]);

    await lists.setRateLevels(fadminA, { lower: 75, upper: 90 });
  });
});

describe("Inactive-Facility blocking and system_admin denial", () => {
  test.each([
    { label: "inactive facility_admin", getClient: () => fadminInactive },
    { label: "inactive staff", getClient: () => staffInactive },
    { label: "inactive Roll call taker", getClient: () => takerInactive },
    { label: "inactive student", getClient: () => studentInactiveClient },
    { label: "system_admin", getClient: () => sysAdmin },
  ])("$label has zero access to Attendance reads and writes", async ({ getClient }) => {
    const client = getClient();
    const now = localToDate("2098-06-15T10:00");
    const period = { from: "2098-06-15", to: "2098-06-15" };

    const [
      levels,
      titleList,
      markList,
      weights,
      cands,
      grps,
      att,
      cells,
      home,
      rep,
      mine,
      directSettings,
      directRollCalls,
      directSummaries,
      directWorkingOn,
    ] = await Promise.all([
      lists.rateLevels(client),
      lists.titles(client),
      lists.marks(client),
      lists.markWeights(client),
      rollCalls.activeStudents(client),
      rollCalls.groups(client),
      attention(client, i18n),
      rateCells(client, period),
      homeRates(client, now),
      report.read(client, i18n, period),
      myAttendance(client, { now }),
      client.from("attendance_settings").select("facility_id"),
      client.from("roll_calls").select("id"),
      client.from("roll_call_summaries").select("id"),
      client.from("roll_call_working_on").select("roll_call_id"),
    ]);

    expect(levels).toBeNull();
    expect(titleList).toEqual([]);
    expect(markList).toEqual([]);
    expect(weights).toEqual([]);
    expect(cands).toEqual([]);
    expect(grps).toEqual([]);
    expect(att).toEqual([]);
    expect(cells).toBeNull();
    expect(home).toBeNull();
    expect(rep.rows).toEqual([]);
    expect(mine).toMatchObject({ levels: null, rate: null, rollCalls: [] });
    expect(directSettings.data).toEqual([]);
    expect(directRollCalls.data).toEqual([]);
    expect(directSummaries.data).toEqual([]);
    expect(directWorkingOn.error?.code).toBe("42501");
    expect(await workingOn.read(client, [1, 2, 3])).toEqual(new Map());

    await expect(lists.setRateLevels(client, { lower: 60, upper: 80 })).rejects.toMatchObject(
      failsWith("errors.forbidden"),
    );
    await expect(lists.addTitle(client, { name: uniqueName("Blocked") })).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(
      rollCalls.start(client, t, { titleId: 2 ** 31 - 1, scope: { kind: "selection" }, studentIds: [stuInactId] }),
    ).rejects.toMatchObject(failsWith("errors.forbidden"));
  });
});
