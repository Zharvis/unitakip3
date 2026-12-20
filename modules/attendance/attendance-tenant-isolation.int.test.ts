// Attendance Facility isolation through the DAL (#303). Reads (settings, Roll calls, takers' lists,
// Report, Home rates, My attendance, Working on), per-Facility names and codes, and the inactive and
// system_admin denial of reads are covered in supabase/tests/attendance/attendance_tenant_isolation.test.sql
// and roll_call_working_on.test.sql. These tests cover the service-role Block snapshot, which picks
// the Facility in TypeScript, and the cross-Facility writes and denied writes that SQL doesn't assert.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueMarkCode, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import * as lists from "@/modules/attendance/lists";
import * as rollCalls from "@/modules/attendance/roll-calls";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

let facA: { id: number; name: string };
let facB: { id: number; name: string };
let facInactive: { id: number; name: string };

let fadminA: UserClient;
let staffA: UserClient;
let takerA: UserClient;
let staffB: UserClient;

let fadminInactive: UserClient;
let staffInactive: UserClient;
let takerInactive: UserClient;
let studentInactiveClient: UserClient;
let sysAdmin: UserClient;

let stuAId: number;
let stuA2Id: number;
let stuInactId: number;
let locAId: number;
let locBId: number;
let marksB: Awaited<ReturnType<typeof fx.seededMarks>>;

beforeAll(async () => {
  [facA, facB, facInactive] = await Promise.all([
    fx.facility({ name: "Att A", isActive: true }),
    fx.facility({ name: "Att B", isActive: true }),
    fx.facility({ name: "Att Inactive", isActive: false }),
  ]);

  const [stuA, stuA2, stuInact, stuTakerInact, locA, locB, mB] = await Promise.all([
    fx.student({ firstName: "Ada", lastName: "AttA", facilityId: facA.id }),
    fx.student({ firstName: "Ben", lastName: "AttA", facilityId: facA.id }),
    fx.student({ firstName: "Alan", lastName: "AttInact", facilityId: facInactive.id }),
    fx.student({ firstName: "Taker", lastName: "AttInact", facilityId: facInactive.id }),
    fx.location("Home A", facA.id),
    fx.location("Home B", facB.id),
    fx.seededMarks(facB.id),
  ]);
  stuAId = stuA.id;
  stuA2Id = stuA2.id;
  stuInactId = stuInact.id;
  locAId = locA.id;
  locBId = locB.id;
  marksB = mB;

  const users = await Promise.all([
    fx.facilityAdmin(facA.id),
    fx.staff(facA.id),
    fx.rollCallTaker(stuA2Id, facA.id),
    fx.staff(facB.id),
    fx.facilityAdmin(facInactive.id),
    fx.staff(facInactive.id),
    fx.rollCallTaker(stuTakerInact.id, facInactive.id),
    fx.studentAccount(stuInactId, facInactive.id),
    fx.systemAdmin(),
  ]);
  [fadminA, staffA, takerA, staffB, fadminInactive, staffInactive, takerInactive, studentInactiveClient, sysAdmin] =
    await Promise.all(users.map(signIn));
});

describe("Attendance Facility isolation through the DAL", () => {
  test("Facility A's admin can't change or delete Facility B's titles and marks, or link a mark to B's Location", async () => {
    const [titleB, markB] = await Promise.all([
      fx.rollCallTitle(uniqueName("Evening"), { facilityId: facB.id }),
      fx.rollCallMark(uniqueName("Trip"), { facilityId: facB.id }),
    ]);
    const markAName = uniqueName("Trip");
    const markACode = uniqueMarkCode();
    const markAId = await lists.addMark(fadminA, { name: markAName, color: "#0891b2", code: markACode });

    await expect(lists.updateTitle(fadminA, titleB.id, { name: uniqueName("Hijack") })).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );
    await expect(lists.deleteTitle(fadminA, titleB.id)).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(lists.deleteMark(fadminA, markB.id)).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(
      lists.updateMark(fadminA, markAId, { name: markAName, color: "#0891b2", code: markACode, locationIds: [locBId] }),
    ).rejects.toMatchObject(failsWith("errors.invalidSelection"));
  });

  test("a taker's Roll call snapshots Facility A's board with the service-role client, and Facility B's staff can't change it", async () => {
    const [titleA, titleB, excMarkA] = await Promise.all([
      fx.rollCallTitle("Morning A", { facilityId: facA.id }),
      fx.rollCallTitle("Morning B", { facilityId: facB.id }),
      fx.rollCallMark("Home A", { facilityId: facA.id }),
    ]);
    await lists.updateMark(fadminA, excMarkA.id, {
      name: excMarkA.name,
      color: excMarkA.color,
      code: excMarkA.code,
      weight: 100,
      locationIds: [locAId],
    });

    const now = new Date();
    await fx.exception(stuAId, {
      startsAt: new Date(now.getTime() - 30 * 60_000).toISOString(),
      endsAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
      locationId: locAId,
      title: "At Home A",
    });

    const rc = await rollCalls.start(takerA, t, {
      titleId: titleA.id,
      scope: { kind: "selection" },
      studentIds: [stuAId, stuA2Id],
      at: now,
      blocksFrom: fx.db,
    });
    const asStaffA = await rollCalls.read(staffA, rc.id);
    expect(asStaffA!.students.find((s) => s.studentId === stuAId)).toMatchObject({
      markId: excMarkA.id,
      prefilled: true,
      block: { label: "At Home A", source: "exception" },
    });

    await expect(rollCalls.setTitle(staffB, rc.id, titleB.id)).rejects.toMatchObject(failsWith("errors.invalidSelection"));
    await expect(rollCalls.setMark(staffB, rc.id, stuAId, marksB.present.id)).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );
    await expect(rollCalls.remove(staffB, rc.id)).rejects.toMatchObject(failsWith("errors.invalidSelection"));
  });

  test.each([
    { label: "inactive facility_admin", getClient: () => fadminInactive },
    { label: "inactive staff", getClient: () => staffInactive },
    { label: "inactive Roll call taker", getClient: () => takerInactive },
    { label: "inactive student", getClient: () => studentInactiveClient },
    { label: "system_admin", getClient: () => sysAdmin },
  ])("$label can't change Attendance settings or start a Roll call", async ({ getClient }) => {
    const client = getClient();
    await expect(lists.setRateLevels(client, { lower: 60, upper: 80 })).rejects.toMatchObject(
      failsWith("errors.forbidden"),
    );
    await expect(lists.addTitle(client, { name: uniqueName("Blocked") })).rejects.toMatchObject(failsWith("errors.forbidden"));
    await expect(
      rollCalls.start(client, t, { titleId: 2 ** 31 - 1, scope: { kind: "selection" }, studentIds: [stuInactId] }),
    ).rejects.toMatchObject(failsWith("errors.forbidden"));
  });
});
