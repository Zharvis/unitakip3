// Schedules Facility isolation through the DAL (#302). Reads (Locations, settings, Holiday periods,
// Uni plans, the board), per-Facility names and system Locations, cross-Facility references on insert,
// confirm/reject/withdraw, and the inactive and system_admin denial are covered in
// supabase/tests/schedules/schedules_tenant_isolation.test.sql. These tests cover the service-role
// reads that filter by Facility in TypeScript, Uni plan submission Notifications (sent by the
// service-role sender), and the cross-Facility writes and reads SQL doesn't assert.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { listInbox } from "@/lib/notifications-server";
import { localToDate } from "@/lib/time";
import * as board from "@/modules/schedules/board";
import { getLocations } from "@/modules/schedules/data";
import * as exceptions from "@/modules/schedules/exceptions";
import * as groupPlan from "@/modules/schedules/group-plan";
import * as location from "@/modules/schedules/location";
import * as submissions from "@/modules/schedules/uni-plan-submission";

const fx = setupFixtures();

const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

let facA: { id: number; name: string };
let facB: { id: number; name: string };

let fadminA: UserClient;
let staffA: UserClient;
let studentAClient: UserClient;
let fadminB: UserClient;
let staffB: UserClient;
let studentBClient: UserClient;

let stuAId: number;
let stuBId: number;
let grpBId: number;
let locAId: number;
let locBId: number;

beforeAll(async () => {
  [facA, facB] = await Promise.all([
    fx.facility({ name: "Sched A", isActive: true }),
    fx.facility({ name: "Sched B", isActive: true }),
  ]);

  const [stuA, stuB, locA, locB, fadminAUser, staffAUser, fadminBUser, staffBUser] = await Promise.all([
    fx.student({ firstName: "Ada", lastName: "SchedA", facilityId: facA.id }),
    fx.student({ firstName: "Grace", lastName: "SchedB", facilityId: facB.id }),
    fx.location("Hall A", facA.id),
    fx.location("Hall B", facB.id),
    fx.facilityAdmin(facA.id),
    fx.staff(facA.id),
    fx.facilityAdmin(facB.id),
    fx.staff(facB.id),
  ]);
  stuAId = stuA.id;
  stuBId = stuB.id;
  locAId = locA.id;
  locBId = locB.id;

  const [grpB, stuAUser, stuBUser] = await Promise.all([
    fx.group("Group B", [stuBId], facB.id),
    fx.studentAccount(stuAId, facA.id),
    fx.studentAccount(stuBId, facB.id),
  ]);
  grpBId = grpB.id;

  [fadminA, staffA, studentAClient, fadminB, staffB, studentBClient] = await Promise.all(
    [fadminAUser, staffAUser, stuAUser, fadminBUser, staffBUser, stuBUser].map(signIn),
  );
});

describe("Schedules Facility isolation through the DAL", () => {
  test("Locations: A's admin can't change B's, and service-role reads keep to the Facility they're given", async () => {
    const createdA = await location.create(fadminA, { name: uniqueName("Studio"), color: "#123456" });
    const createdB = await location.create(fadminB, { name: uniqueName("Studio"), color: "#654321" });

    await expect(location.update(fadminA, createdB, { name: uniqueName("Hijack") })).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );
    await expect(location.remove(fadminA, createdB)).rejects.toMatchObject(failsWith("errors.invalidSelection"));

    const [svcLocsA, svcBoardLocsB] = await Promise.all([getLocations(fx.db, facA.id), board.locations(fx.db, facB.id)]);
    expect(svcLocsA.every((l) => l.facility_id === facA.id)).toBe(true);
    expect(svcLocsA.some((l) => l.id === createdA)).toBe(true);
    expect(svcBoardLocsB.some((l) => l.id === createdB)).toBe(true);
    expect(svcBoardLocsB.some((l) => l.id === createdA)).toBe(false);
  });

  test("A's staff can't see or change B's Exceptions or rename and delete B's Group plan archives", async () => {
    const archB = await fx.groupPlanArchive(grpBId, {
      name: "B Archive",
      entries: [{ weekday: 3, start: "15:00", end: "16:00", locationId: locBId, title: "B Drill" }],
    });
    await expect(groupPlan.renameArchive(staffA, archB.id, "Hijack")).rejects.toMatchObject(
      failsWith("errors.invalidSelection"),
    );
    await expect(groupPlan.deleteArchive(staffA, archB.id)).rejects.toMatchObject(failsWith("errors.invalidSelection"));

    const excB = { startsAt: "2098-11-18T10:00", endsAt: "2098-11-18T11:00", locationId: locBId, title: "Only B" };
    const excBId = await exceptions.add(staffB, stuBId, excB);
    expect(
      await exceptions.inPeriod(staffA, { from: localToDate("2098-11-18T00:00"), until: localToDate("2098-11-19T00:00") }),
    ).toEqual([]);
    await expect(exceptions.edit(staffA, excBId, { ...excB, locationId: locAId, title: "Hack" })).rejects.toMatchObject(
      failsWith("errors.exceptionGone"),
    );
    await expect(exceptions.remove(staffA, excBId)).rejects.toMatchObject(failsWith("errors.exceptionGone"));
  });

  test("a Uni plan submission in B notifies only B's staff, stays out of A's review, and its confirmation reaches only B's Student", async () => {
    const entriesJson = JSON.stringify([{ weekday: 2, start_time: "10:00", end_time: "11:30", title: "Physics B" }]);
    const subBId = await submissions.submit(studentBClient, entriesJson);
    const key = `uni-plan-submission:${subBId}`;

    const [inboxA, inboxB, queueA, queueB, countA] = await Promise.all([
      listInbox(staffA, { filter: "unread" }),
      listInbox(staffB, { filter: "unread" }),
      submissions.pendingQueue(staffA),
      submissions.pendingQueue(staffB),
      submissions.pendingCount(staffA),
    ]);
    expect(inboxA.items.some((item) => item.settle_key === key)).toBe(false);
    expect(inboxB.items.some((item) => item.settle_key === key)).toBe(true);
    expect(queueA.some((s) => s.id === subBId)).toBe(false);
    expect(countA).toBe(0);

    const subBPublicId = queueB.find((s) => s.id === subBId)!.public_id;
    expect(await submissions.forReview(staffA, subBId)).toBeNull();
    expect(await submissions.forReviewByPublicId(staffA, subBPublicId)).toBeNull();

    await submissions.confirm(staffB, subBId);
    const [stuAInbox, stuBInbox] = await Promise.all([
      listInbox(studentAClient, { filter: "unread" }),
      listInbox(studentBClient, { filter: "unread" }),
    ]);
    expect(stuAInbox.items).toEqual([]);
    expect(stuBInbox.items.some((item) => item.kind === "uni_plan_submission_confirmed")).toBe(true);
  });
});
