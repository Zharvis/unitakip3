// Duties Facility isolation through the DAL (#304). Reads (catalog, plans, rounds, Staff Home,
// My duties), per-Facility names, codes and default areas, and the inactive and system_admin denial
// are covered in supabase/tests/duties/duties_tenant_isolation.test.sql. These tests cover the
// cross-Facility writes SQL doesn't assert, the error keys the DAL turns them into, and publish
// Notifications, which the service-role sender sends to the Facility TypeScript gives it.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueDutyTypeCode, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { listInbox } from "@/lib/notifications-server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";

const fx = setupFixtures();

let facAId: number;
let facBId: number;

let fadminA: UserClient;
let staffA: UserClient;
let fadminB: UserClient;
let staffB: UserClient;

let stuA1Id: number;
let stuB1Id: number;
let stuA1Client: UserClient;
let stuB1Client: UserClient;

async function failure(call: Promise<unknown>): Promise<UserError> {
  const err = await call.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(UserError);
  return err as UserError;
}

beforeAll(async () => {
  const [facA, facB] = await Promise.all([
    fx.facility({ name: "Duties Fac A", isActive: true }),
    fx.facility({ name: "Duties Fac B", isActive: true }),
  ]);
  facAId = facA.id;
  facBId = facB.id;

  const [fadminAUser, staffAUser, fadminBUser, staffBUser, stuA1, stuB1] = await Promise.all([
    fx.facilityAdmin(facAId),
    fx.staff(facAId),
    fx.facilityAdmin(facBId),
    fx.staff(facBId),
    fx.student({ firstName: "Ada", lastName: "Alpha", facilityId: facAId }),
    fx.student({ firstName: "Cem", lastName: "Beta", facilityId: facBId }),
  ]);
  stuA1Id = stuA1.id;
  stuB1Id = stuB1.id;

  const [stuA1Acc, stuB1Acc] = await Promise.all([fx.studentAccount(stuA1Id), fx.studentAccount(stuB1Id)]);
  [fadminA, staffA, fadminB, staffB, stuA1Client, stuB1Client] = await Promise.all(
    [fadminAUser, staffAUser, fadminBUser, staffBUser, stuA1Acc, stuB1Acc].map(signIn),
  );
});

describe("Duties Facility isolation through the DAL", () => {
  test("Facility A's admin can't change Facility B's Duty areas and types, or use B's area", async () => {
    const areaAId = await catalog.addDutyArea(fadminA, { name: uniqueName("Kitchen") });
    const areaBId = await catalog.addDutyArea(fadminB, { name: uniqueName("Kitchen") });
    const dtA = await catalog.addDutyType(fadminA, { name: uniqueName("Dishes"), code: uniqueDutyTypeCode(), areaId: areaAId });
    const dtB = await catalog.addDutyType(fadminB, { name: uniqueName("Breakfast"), code: uniqueDutyTypeCode(), areaId: areaBId });

    const keys = [
      await failure(catalog.renameDutyArea(fadminA, areaBId, { name: "Tamper" })),
      await failure(catalog.moveDutyArea(fadminA, areaBId, true)),
      await failure(catalog.deleteDutyArea(fadminA, areaBId)),
      await failure(catalog.addDutyType(fadminA, { name: uniqueName("Cross"), code: uniqueDutyTypeCode(), areaId: areaBId })),
      await failure(catalog.updateDutyType(fadminA, dtB, { name: "Tamper", code: uniqueDutyTypeCode() })),
      await failure(catalog.updateDutyType(fadminA, dtA, { name: "Move Cross", code: uniqueDutyTypeCode(), areaId: areaBId })),
      await failure(catalog.moveDutyType(fadminA, dtB, true)),
      await failure(catalog.retireDutyType(fadminA, dtB, true)),
      await failure(catalog.deleteDutyType(fadminA, dtB)),
    ].map((e) => e.key);
    expect(keys).toEqual(Array(9).fill("errors.invalidSelection"));

    await catalog.deleteDutyType(fadminA, dtA);
    await catalog.deleteDutyType(fadminB, dtB);
    await catalog.deleteDutyArea(fadminA, areaAId);
    await catalog.deleteDutyArea(fadminB, areaBId);
  });

  test("Facility A's staff can't touch Facility B's plans, and each publish notifies only its own Facility", async () => {
    const dtA1 = await catalog.addDutyType(fadminA, { name: uniqueName("Tea A"), code: uniqueDutyTypeCode() });
    const dtB1 = await catalog.addDutyType(fadminB, { name: uniqueName("Kitchen B"), code: uniqueDutyTypeCode() });

    const pastB = await plans.recordPastRound(staffB, {
      title: "Beta Past 1",
      publishedAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
      assignments: [{ studentId: stuB1Id, dutyTypeId: dtB1 }],
    });
    const draftA = await plans.createDutyPlanDraft(staffA, { title: "Alpha Active" });
    const draftB = await plans.createDutyPlanDraft(staffB, { title: "Beta Active" });

    expect((await failure(plans.createDutyPlanDraft(staffA, { copyFromPlanId: pastB.id }))).key).toBe(
      "errors.invalidSelection",
    );
    expect((await failure(plans.updateDraftTitle(staffA, draftB, "Hack"))).key).toBe("duties.errors.noDraft");
    expect((await failure(plans.discardDutyPlanDraft(staffA, draftB))).key).toBe("duties.errors.noDraft");

    await plans.setDraftStudentDuties(staffA, draftA, stuA1Id, [dtA1]);
    await plans.setDraftStudentDuties(staffB, draftB, stuB1Id, [dtB1]);
    await plans.publishDutyPlanDraft(staffA);
    await plans.publishDutyPlanDraft(staffB);

    const [inboxA1, inboxB1] = await Promise.all([listInbox(stuA1Client), listInbox(stuB1Client)]);
    expect(inboxA1.items.map((n) => n.facility_id)).toEqual([facAId]);
    expect(inboxB1.items.map((n) => n.facility_id)).toEqual([facBId]);

    // Facility A's active plan can't take Facility B's Student.
    const activeAUpdated = (await plans.activePlanMeta(staffA))!.updatedAt;
    expect(
      (
        await failure(
          plans.editPublishedPlan(staffA, {
            planId: draftA,
            expectedUpdatedAt: activeAUpdated,
            assignments: [{ studentId: stuB1Id, dutyTypeId: dtA1 }],
          }),
        )
      ).key,
    ).toBe("errors.invalidSelection");
  });
});
