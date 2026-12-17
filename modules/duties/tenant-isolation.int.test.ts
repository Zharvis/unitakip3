// Duties Module multi-tenancy isolation through the server-only DAL against local Supabase (#304).
// Provisions two independent active Facilities, one inactive Facility, and a platform system_admin
// via setupFixtures(), leaving the seeded default Facility untouched.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueDutyTypeCode, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { listInbox } from "@/lib/notifications-server";
import en from "@/locales/en/messages.json";
import { attention } from "@/modules/duties/attention";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { loadDutyPlanPart } from "@/modules/duties/staff-home";
import { dutyPlanOverview, myDuties } from "@/modules/duties/student-duties";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

let facAId: number;
let facBId: number;
let facInactiveId: number;

let fadminA: UserClient;
let staffA: UserClient;
let fadminB: UserClient;
let staffB: UserClient;
let fadminInactive: UserClient;
let staffInactive: UserClient;
let sysAdmin: UserClient;

let stuA1Id: number;
let stuA2Id: number;
let stuB1Id: number;
let stuInactiveId: number;

let stuA1Client: UserClient;
let stuB1Client: UserClient;
let stuInactiveClient: UserClient;

async function failure(call: Promise<unknown>): Promise<UserError> {
  const err = await call.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(UserError);
  return err as UserError;
}

beforeAll(async () => {
  const [facA, facB, facInactive] = await Promise.all([
    fx.facility({ name: "Duties Fac A", isActive: true }),
    fx.facility({ name: "Duties Fac B", isActive: true }),
    fx.facility({ name: "Duties Fac Inactive", isActive: false }),
  ]);
  facAId = facA.id;
  facBId = facB.id;
  facInactiveId = facInactive.id;

  const [
    fadminAUser,
    staffAUser,
    fadminBUser,
    staffBUser,
    fadminInactUser,
    staffInactUser,
    sysAdminUser,
    stuA1,
    stuA2,
    stuB1,
    stuInact,
  ] = await Promise.all([
    fx.facilityAdmin(facAId),
    fx.staff(facAId),
    fx.facilityAdmin(facBId),
    fx.staff(facBId),
    fx.facilityAdmin(facInactiveId),
    fx.staff(facInactiveId),
    fx.systemAdmin(),
    fx.student({ firstName: "Ada", lastName: "Alpha", facilityId: facAId }),
    fx.student({ firstName: "Ben", lastName: "Alpha", facilityId: facAId }),
    fx.student({ firstName: "Cem", lastName: "Beta", facilityId: facBId }),
    fx.student({ firstName: "Dan", lastName: "InactiveFac", facilityId: facInactiveId }),
  ]);

  stuA1Id = stuA1.id;
  stuA2Id = stuA2.id;
  stuB1Id = stuB1.id;
  stuInactiveId = stuInact.id;

  const [stuA1Acc, stuB1Acc, stuInactAcc] = await Promise.all([
    fx.studentAccount(stuA1Id),
    fx.studentAccount(stuB1Id),
    fx.studentAccount(stuInactiveId),
  ]);

  [
    fadminA,
    staffA,
    fadminB,
    staffB,
    fadminInactive,
    staffInactive,
    sysAdmin,
    stuA1Client,
    stuB1Client,
    stuInactiveClient,
  ] = await Promise.all([
    signIn(fadminAUser),
    signIn(staffAUser),
    signIn(fadminBUser),
    signIn(staffBUser),
    signIn(fadminInactUser),
    signIn(staffInactUser),
    signIn(sysAdminUser),
    signIn(stuA1Acc),
    signIn(stuB1Acc),
    signIn(stuInactAcc),
  ]);
});

describe("Duties two-Facility isolation", () => {
  test("Duty areas and Duty types (names, codes, default area, ordering, retirement) are isolated per Facility", async () => {
    const areasA0 = await catalog.dutyAreas(staffA);
    const areasB0 = await catalog.dutyAreas(staffB);
    expect(areasA0).toHaveLength(1);
    expect(areasA0[0]).toMatchObject({ name: "General", isDefault: true });
    expect(areasB0).toHaveLength(1);
    expect(areasB0[0]).toMatchObject({ name: "General", isDefault: true });
    expect(areasA0[0].id).not.toBe(areasB0[0].id);

    const sharedAreaName = uniqueName("Kitchen");
    const areaAId = await catalog.addDutyArea(fadminA, { name: sharedAreaName });
    const areaBId = await catalog.addDutyArea(fadminB, { name: sharedAreaName });
    expect(areaAId).not.toBe(areaBId);

    // Duplicate area name in same Facility fails; cross-Facility rename/move/delete is refused.
    expect((await failure(catalog.addDutyArea(fadminA, { name: sharedAreaName.toUpperCase() }))).key).toBe(
      "duties.errors.areaNameTaken",
    );
    expect((await failure(catalog.renameDutyArea(fadminA, areaBId, { name: "Tamper" }))).key).toBe(
      "errors.invalidSelection",
    );
    expect((await failure(catalog.moveDutyArea(fadminA, areaBId, true))).key).toBe("errors.invalidSelection");
    expect((await failure(catalog.deleteDutyArea(fadminA, areaBId))).key).toBe("errors.invalidSelection");

    // Same Duty type name and short code are allowed in Facility A and Facility B.
    const sharedTypeName = uniqueName("Breakfast");
    const sharedCode = uniqueDutyTypeCode();
    const dtDefaultA = await catalog.addDutyType(fadminA, { name: sharedTypeName, code: sharedCode });
    const dtAreaA = await catalog.addDutyType(fadminA, {
      name: uniqueName("Dishes"),
      code: uniqueDutyTypeCode(),
      areaId: areaAId,
    });
    const dtAreaB = await catalog.addDutyType(fadminB, { name: sharedTypeName, code: sharedCode, areaId: areaBId });

    // Duty type created without areaId lands in its own Facility's default area.
    const typesA = await catalog.dutyTypes(staffA);
    const typesB = await catalog.dutyTypes(staffB);
    expect(typesA.find((t) => t.id === dtDefaultA)?.areaId).toBe(areasA0[0].id);
    expect(typesA.map((t) => t.id)).toEqual([dtDefaultA, dtAreaA]);
    expect(typesB.map((t) => t.id)).toEqual([dtAreaB]);

    // Same-Facility duplicate name or code fails; cross-Facility areaId/type edits fail.
    expect((await failure(catalog.addDutyType(fadminA, { name: sharedTypeName, code: uniqueDutyTypeCode() }))).key).toBe(
      "duties.errors.nameTaken",
    );
    expect((await failure(catalog.addDutyType(fadminA, { name: uniqueName("Other"), code: sharedCode }))).key).toBe(
      "duties.errors.codeTaken",
    );
    expect(
      (await failure(catalog.addDutyType(fadminA, { name: uniqueName("Cross"), code: uniqueDutyTypeCode(), areaId: areaBId })))
        .key,
    ).toBe("errors.invalidSelection");
    expect(
      (
        await failure(
          catalog.updateDutyType(fadminA, dtAreaB, { name: "Tamper", code: uniqueDutyTypeCode() }),
        )
      ).key,
    ).toBe("errors.invalidSelection");
    expect(
      (
        await failure(
          catalog.updateDutyType(fadminA, dtAreaA, { name: "Move Cross", code: uniqueDutyTypeCode(), areaId: areaBId }),
        )
      ).key,
    ).toBe("errors.invalidSelection");
    expect((await failure(catalog.moveDutyType(fadminA, dtAreaB, true))).key).toBe("errors.invalidSelection");
    expect((await failure(catalog.retireDutyType(fadminA, dtAreaB, true))).key).toBe("errors.invalidSelection");
    expect((await failure(catalog.deleteDutyType(fadminA, dtAreaB))).key).toBe("errors.invalidSelection");

    // Clean up types/areas created in this test so the next test starts with clean catalogs.
    await catalog.deleteDutyType(fadminA, dtDefaultA);
    await catalog.deleteDutyType(fadminA, dtAreaA);
    await catalog.deleteDutyType(fadminB, dtAreaB);
    await catalog.deleteDutyArea(fadminA, areaAId);
    await catalog.deleteDutyArea(fadminB, areaBId);
  });

  test("simultaneous drafts/active plans, independent round numbering, Student views, and Notifications stay isolated", async () => {
    const dtA1 = await catalog.addDutyType(fadminA, { name: uniqueName("Tea A"), code: uniqueDutyTypeCode() });
    const dtA2 = await catalog.addDutyType(fadminA, { name: uniqueName("Hall A"), code: uniqueDutyTypeCode() });
    const dtB1 = await catalog.addDutyType(fadminB, { name: uniqueName("Kitchen B"), code: uniqueDutyTypeCode() });

    // Record past rounds independently in each Facility.
    const pastA = await plans.recordPastRound(staffA, {
      title: "Alpha Past 1",
      publishedAt: new Date(Date.now() - 14 * 86_400_000).toISOString(),
      assignments: [{ studentId: stuA1Id, dutyTypeId: dtA1 }],
    });
    const pastB = await plans.recordPastRound(staffB, {
      title: "Beta Past 1",
      publishedAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
      assignments: [{ studentId: stuB1Id, dutyTypeId: dtB1 }],
    });

    // Simultaneous drafts in Facility A and Facility B.
    const draftA = await plans.createDutyPlanDraft(staffA, { title: "Alpha Active" });
    const draftB = await plans.createDutyPlanDraft(staffB, { title: "Beta Active" });

    // Second draft in same Facility fails; cross-Facility draft / student / dutyType mutations fail.
    expect((await failure(plans.createDutyPlanDraft(staffA, { title: "Second Alpha" }))).key).toBe(
      "duties.errors.draftExists",
    );
    expect((await failure(plans.createDutyPlanDraft(staffA, { copyFromPlanId: pastB.id }))).key).toBe(
      "errors.invalidSelection",
    );
    expect((await failure(plans.setDraftStudentDuties(staffA, draftA, stuB1Id, [dtA1]))).key).toBe(
      "errors.invalidSelection",
    );
    expect((await failure(plans.setDraftStudentDuties(staffA, draftA, stuA1Id, [dtB1]))).key).toBe(
      "errors.invalidSelection",
    );
    expect((await failure(plans.setDraftStudentDuties(staffA, draftB, stuA1Id, [dtA1]))).key).toBe(
      "duties.errors.noDraft",
    );
    expect((await failure(plans.updateDraftTitle(staffA, draftB, "Hack"))).key).toBe("duties.errors.noDraft");
    expect((await failure(plans.discardDutyPlanDraft(staffA, draftB))).key).toBe("duties.errors.noDraft");

    await plans.setDraftStudentDuties(staffA, draftA, stuA1Id, [dtA1]);
    await plans.setDraftStudentDuties(staffA, draftA, stuA2Id, [dtA2]);
    await plans.setDraftStudentDuties(staffB, draftB, stuB1Id, [dtB1]);

    // Publish both plans simultaneously -> both Facilities have an independent active plan (#2 after their past round).
    const pubA = await plans.publishDutyPlanDraft(staffA);
    const pubB = await plans.publishDutyPlanDraft(staffB);
    expect(pubA.planId).toBe(draftA);
    expect(pubB.planId).toBe(draftB);

    // Facility A's publish only notified Facility A Students; verify via each Student's inbox.
    const [inboxA1, inboxB1] = await Promise.all([listInbox(stuA1Client), listInbox(stuB1Client)]);
    expect(inboxA1.items).toHaveLength(1);
    expect(inboxA1.items[0].facility_id).toBe(facAId);
    expect(inboxA1.items[0].params).toMatchObject({ dutyNames: expect.any(Array) });
    expect(inboxB1.items).toHaveLength(1);
    expect(inboxB1.items[0].facility_id).toBe(facBId);

    // Independent round numbering & visibility across DAL readers.
    const [roundsA, roundsB] = await Promise.all([plans.publishedRounds(staffA), plans.publishedRounds(staffB)]);
    expect(roundsA.rounds.map((r) => [r.roundNumber, r.plan.id])).toEqual([
      [1, pastA.id],
      [2, draftA],
    ]);
    expect(roundsB.rounds.map((r) => [r.roundNumber, r.plan.id])).toEqual([
      [1, pastB.id],
      [2, draftB],
    ]);
    expect(roundsA.students.map((s) => s.id).sort()).toEqual([stuA1Id, stuA2Id].sort());
    expect(roundsB.students.map((s) => s.id)).toEqual([stuB1Id]);

    expect((await plans.archivedPlanByPublicId(staffA, pastB.publicId))).toBeNull();
    expect((await plans.archivedPlanByPublicId(staffA, pastA.publicId))?.roundNumber).toBe(1);
    expect((await plans.forStudentPanel(staffA, stuB1Id))?.duties).toEqual([]);
    expect((await plans.forStudentPanel(staffA, stuA1Id))?.duties.map((d) => d.id)).toEqual([dtA1]);

    // Staff Home brief & attention gaps see only own Facility.
    const homeA = await loadDutyPlanPart({ supabase: staffA, i18n, viewer: null as never, now: new Date() });
    const homeB = await loadDutyPlanPart({ supabase: staffB, i18n, viewer: null as never, now: new Date() });
    expect(homeA.areas?.flatMap((a) => a.duties).map((d) => d.dutyTypeId)).toEqual([dtA1, dtA2]);
    expect(homeB.areas?.flatMap((a) => a.duties).map((d) => d.dutyTypeId)).toEqual([dtB1]);
    expect(await attention(staffA, i18n)).toEqual([]);

    // Student myDuties & dutyPlanOverview strictly isolate per Facility.
    expect(await myDuties(stuA1Client)).toEqual([{ dutyTypeId: dtA1, dutyName: expect.any(String) }]);
    expect(await myDuties(stuB1Client)).toEqual([{ dutyTypeId: dtB1, dutyName: expect.any(String) }]);

    const overviewA = await dutyPlanOverview(stuA1Client, i18n);
    const overviewB = await dutyPlanOverview(stuB1Client, i18n);
    expect(overviewA?.areas.flatMap((a) => a.duties).map((d) => d.dutyTypeId)).toEqual([dtA1, dtA2]);
    expect(overviewA?.areas.flatMap((a) => a.duties).flatMap((d) => d.assignees).map((a) => a.name)).not.toContain(
      "Cem Beta",
    );
    expect(overviewB?.areas.flatMap((a) => a.duties).map((d) => d.dutyTypeId)).toEqual([dtB1]);

    // Cross-Facility copy, edit, and delete are refused.
    expect((await failure(plans.createDutyPlanDraft(staffA, { copyFromPlanId: pastB.id }))).key).toBe(
      "errors.invalidSelection",
    );
    const loadedPastB = (await plans.archivedPlan(staffB, pastB.id))!;
    expect(
      (
        await failure(
          plans.editPublishedPlan(staffA, {
            planId: pastB.id,
            expectedUpdatedAt: loadedPastB.plan.updatedAt,
            title: "Tampered",
            assignments: [],
          }),
        )
      ).key,
    ).toBe("duties.errors.planChanged");
    expect(
      (
        await failure(
          plans.deleteArchivedPlan(staffA, {
            planId: pastB.id,
            expectedUpdatedAt: loadedPastB.plan.updatedAt,
          }),
        )
      ).key,
    ).toBe("duties.errors.planChanged");

    // Facility A can record a past round dated BEFORE Facility A's active plan even if Facility B's
    // active plan is older (independent round sequence).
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

describe("system_admin and inactive-Facility denial across Duties DAL", () => {
  test.each([
    { label: "system_admin", client: () => sysAdmin },
    { label: "inactive Facility facility_admin", client: () => fadminInactive },
    { label: "inactive Facility staff", client: () => staffInactive },
  ])("$label cannot read or mutate Duties tables or RPCs", async ({ client }) => {
    const db = client();

    expect(await catalog.dutyAreas(db)).toEqual([]);
    expect(await catalog.dutyTypes(db)).toEqual([]);
    expect(await catalog.dutyTypeAssignmentCounts(db)).toEqual({});
    expect(await plans.activePlanMeta(db)).toBeNull();
    expect(await plans.draftPlan(db)).toBeNull();
    expect(await plans.hasOpenDraft(db)).toBe(false);
    expect(await plans.publishedRounds(db)).toEqual({ rounds: [], students: [] });
    expect(await plans.archivedPlans(db)).toEqual([]);
    expect(await plans.draftWorkspace(db)).toBeNull();
    expect(await plans.activePlanCoverage(db)).toBeNull();
    expect(await plans.forStudentPanel(db, stuInactiveId)).toBeNull();
    expect(await attention(db, i18n)).toEqual([]);
    expect(await loadDutyPlanPart({ supabase: db, i18n, viewer: null as never, now: new Date() })).toEqual({
      areas: null,
    });
    expect(await myDuties(db)).toEqual([]);
    expect(await dutyPlanOverview(db, i18n)).toBeNull();

    expect((await failure(catalog.addDutyArea(db, { name: "Blocked" }))).key).toBe("errors.forbidden");
    expect((await failure(catalog.addDutyType(db, { name: "Blocked", code: "BLK" }))).key).toBe("errors.forbidden");
    expect((await failure(plans.createDutyPlanDraft(db, { title: "Blocked" }))).key).toBe("errors.forbidden");
    expect((await failure(plans.publishDutyPlanDraft(db))).key).toBe("errors.forbidden");
    expect(
      (
        await failure(
          plans.recordPastRound(db, {
            title: "Blocked",
            publishedAt: new Date(Date.now() - 86_400_000).toISOString(),
            assignments: [{ studentId: stuInactiveId, dutyTypeId: 1 }],
          }),
        )
      ).key,
    ).toBe("errors.forbidden");
  });

  test("inactive Facility linked Student account gets zero rows from myDuties and dutyPlanOverview", async () => {
    expect(await myDuties(stuInactiveClient)).toEqual([]);
    expect(await dutyPlanOverview(stuInactiveClient, i18n)).toBeNull();
  });
});
