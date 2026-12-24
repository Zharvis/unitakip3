// Standing Duty plans & assignments through the server-only DAL against the local Supabase stack.
// Because duty_plans enforces one `draft` and one `active` slot per Facility, this file cleans up its
// Facility's plans via service_role (`fx.db`) before and after tests so they stay isolated.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueDutyTypeCode, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { latestRound } from "@/modules/duties/plans-model";

const fx = setupFixtures();
const madeDutyTypes: number[] = [];
const madePlans: number[] = [];

let admin: UserClient;
let staff1: UserClient;
let staff2: UserClient;
let studentClient: UserClient;
let staff1Id: string;

let adaId: number;
let benId: number;
let cyId: number;
let inactiveId: number;
let groupId: number;

async function cleanupDutyPlans() {
  if (madePlans.length > 0) {
    await fx.db.from("duty_plans").delete().in("id", madePlans);
    madePlans.length = 0;
  }
  // Ensure singleton draft/active slots are clear if an earlier test left one behind.
  await fx.db.from("duty_plans").delete().eq("facility_id", await fx.ownFacilityId()).in("status", ["draft", "planned", "active"]);
}

beforeAll(async () => {
  const [adminUser, s1, s2, ada, ben, cy, inactive] = await Promise.all([
    fx.facilityAdmin(),
    fx.staff(),
    fx.staff(),
    fx.student({ firstName: "Ada", lastName: "Plans" }),
    fx.student({ firstName: "Ben", lastName: "Plans" }),
    fx.student({ firstName: "Cy", lastName: "Plans" }),
    fx.student({ firstName: "Dana", lastName: "Inactive", isActive: false }),
  ]);
  staff1Id = s1.id;
  adaId = ada.id;
  benId = ben.id;
  cyId = cy.id;
  inactiveId = inactive.id;

  const [grp, studentAccount] = await Promise.all([
    fx.group("Duty Group", [adaId, benId]),
    fx.studentAccount(adaId),
  ]);
  groupId = grp.id;

  [admin, staff1, staff2, studentClient] = await Promise.all([
    signIn(adminUser),
    signIn(s1),
    signIn(s2),
    signIn(studentAccount),
  ]);
});

beforeEach(async () => {
  await cleanupDutyPlans();
  // Ensure test students are active at the start of each test.
  await fx.db.from("students").update({ is_active: true }).in("id", [adaId, benId, cyId]);
  await fx.db.from("students").update({ is_active: false }).eq("id", inactiveId);
});

afterAll(async () => {
  await cleanupDutyPlans();
  if (madeDutyTypes.length > 0) {
    await fx.db.from("duty_types").delete().in("id", madeDutyTypes);
  }
});

async function newDutyType(name: string, kind: catalog.DutyKind = "duty") {
  const code = uniqueDutyTypeCode();
  const id = await catalog.addDutyType(admin, { name: uniqueName(name), code, kind });
  madeDutyTypes.push(id);
  return id;
}

async function failure(call: Promise<unknown>) {
  const error = await call.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(UserError);
  return error as UserError;
}

describe("Duty plans DAL lifecycle", () => {
  test("staff create, collaboratively edit, and publish a draft; second concurrent draft is rejected", async () => {
    const kitchen = await newDutyType("Kitchen");
    const tea = await newDutyType("Tea");

    expect(await plans.activePlanMeta(staff1)).toBeNull();
    expect(await plans.draftPlan(staff1)).toBeNull();
    expect(await plans.hasOpenDraft(staff1)).toBe(false);
    expect(await plans.activePlanCoverage(staff1)).toBeNull();

    const draftId = await plans.createDutyPlanDraft(staff1, { title: "  November 2026  " });
    madePlans.push(draftId);
    expect(await plans.hasOpenDraft(staff1)).toBe(true);
    expect(await plans.hasOpenDraft(studentClient)).toBe(false);

    // Second concurrent draft fails cleanly.
    expect((await failure(plans.createDutyPlanDraft(staff2))).key).toBe("duties.errors.draftExists");

    // Another staff member collaborates on the shared draft immediately.
    await plans.updateDraftTitle(staff2, draftId, "December 2026");
    await plans.setDraftStudentDuties(staff2, draftId, adaId, [kitchen, tea]);
    await plans.setDraftStudentDuties(staff1, draftId, benId, [tea]);

    // Inactive student cannot be assigned.
    expect((await failure(plans.setDraftStudentDuties(staff1, draftId, inactiveId, [kitchen]))).key).toBe(
      "duties.errors.cannotAssign",
    );

    const draft = await plans.draftPlan(staff1);
    expect(draft?.plan.title).toBe("December 2026");
    expect(draft?.assignments).toHaveLength(3);

    // Publish atomically promotes draft -> active and returns changed students.
    const pub = await plans.publishDutyPlanDraft(staff1);
    expect(pub.planId).toBe(draftId);
    expect(pub.archivedPlanId).toBeNull();

    const changed = pub.changedStudents.filter((c) => [adaId, benId, cyId].includes(c.studentId));
    expect(changed).toHaveLength(2);
    expect(changed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ studentId: adaId, dutyTypeIds: [kitchen, tea] }),
        expect.objectContaining({ studentId: benId, dutyTypeIds: [tea] }),
      ]),
    );

    expect(await plans.draftPlan(staff1)).toBeNull();
    expect(await plans.hasOpenDraft(staff1)).toBe(false);
    const active = await plans.activePlanMeta(staff1);
    expect(active?.id).toBe(draftId);
    expect(active?.status).toBe("active");
    expect(active?.publishedBy).toBe(staff1Id);
    expect(active?.publishedByName).toBe("Test staff");
    expect(active?.publishedAt).not.toBeNull();

    // activePlanCoverage evaluates active plan coverage and blocks Student accounts.
    const coverage = await plans.activePlanCoverage(staff1, { pageSize: 2 });
    expect(coverage).not.toBeNull();
    expect(coverage!.coveredCount).toBeGreaterThanOrEqual(2);
    expect(coverage!.inactiveStudentCount).toBe(0);
    expect(await plans.activePlanCoverage(studentClient)).toBeNull();
  });

  test("copying active plan omits inactive students; inactive student added before deactivation blocks publish until removed", async () => {
    const kitchen = await newDutyType("Kitchen copy");
    const tea = await newDutyType("Tea copy");

    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Plan 1" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen]);
    await plans.setDraftStudentDuties(staff1, plan1, benId, [tea]);
    await plans.publishDutyPlanDraft(staff1);

    // Deactivate Ben while Ben is on active plan 1.
    await fx.db.from("students").update({ is_active: false }).eq("id", benId);

    // Copy active plan to draft -> Ben is omitted automatically.
    const plan2 = await plans.createDutyPlanDraft(staff2, { copyFromPlanId: plan1, title: "Plan 2" });
    madePlans.push(plan2);
    const copied = await plans.draftPlan(staff2);
    expect(copied?.assignments).toEqual([{ dutyTypeId: kitchen, studentId: adaId }]);

    // Add Cy, then deactivate Cy -> publish is blocked until Cy is removed.
    await plans.setDraftStudentDuties(staff2, plan2, cyId, [tea]);
    await fx.db.from("students").update({ is_active: false }).eq("id", cyId);

    expect((await failure(plans.publishDutyPlanDraft(staff2))).key).toBe(
      "duties.errors.inactiveStudentsInDraft",
    );

    // Remove inactive Cy from draft and reactivate Ben so Ben's diff shows cleared.
    await plans.setDraftStudentDuties(staff2, plan2, cyId, []);
    await fx.db.from("students").update({ is_active: true }).eq("id", benId);

    const pub2 = await plans.publishDutyPlanDraft(staff2);
    expect(pub2.planId).toBe(plan2);
    expect(pub2.archivedPlanId).toBe(plan1);
    // Ada was Kitchen before and Kitchen after -> NOT in changedStudents!
    // Ben was Tea before and nothing now -> cleared!
    expect(pub2.changedStudents.map((c) => c.studentId)).not.toContain(adaId);
    expect(pub2.changedStudents.find((c) => c.studentId === benId)).toMatchObject({
      studentId: benId,
      dutyTypeIds: [],
      dutyNames: [],
    });
  });

  test("schedulePlannedRound turns the draft into a Planned round listed by plannedRounds, freeing the draft slot", async () => {
    const kitchen = await newDutyType("Kitchen");
    const draftId = await plans.createDutyPlanDraft(staff1, { title: "February" });
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff1, draftId, adaId, [kitchen]);

    expect((await failure(plans.schedulePlannedRound(staff1, { publishAt: "2000-01-01T00:00:00Z" }))).key).toBe(
      "duties.errors.plannedRoundNotInFuture",
    );

    await plans.schedulePlannedRound(staff1, { publishAt: "2099-02-01T00:00:00Z" });

    expect(await plans.hasOpenDraft(staff1)).toBe(false);
    expect(await plans.plannedRounds(staff1)).toEqual([
      expect.objectContaining({
        id: draftId,
        status: "planned",
        title: "February",
        publishedBy: staff1Id,
      }),
    ]);
    expect(Date.parse((await plans.plannedRounds(staff1))[0].publishedAt!)).toBe(Date.parse("2099-02-01T00:00:00Z"));
    expect(await plans.plannedRounds(studentClient)).toEqual([]);
  });

  test("a Planned round can be published now, unscheduled back into the draft, or deleted", async () => {
    const kitchen = await newDutyType("Kitchen");
    const plan = async (title: string, publishAt: string) => {
      const id = await plans.createDutyPlanDraft(staff1, { title });
      madePlans.push(id);
      await plans.setDraftStudentDuties(staff1, id, adaId, [kitchen]);
      await plans.schedulePlannedRound(staff1, { publishAt });
      return (await plans.plannedRounds(staff1)).find((p) => p.id === id)!;
    };
    const march = await plan("March", "2099-03-01T00:00:00Z");
    const april = await plan("April", "2099-04-01T00:00:00Z");
    const may = await plan("May", "2099-05-01T00:00:00Z");

    const published = await plans.publishPlannedRoundNow(staff2, { planId: march.id, expectedUpdatedAt: march.updatedAt });
    expect(published.changedStudents.map((c) => c.studentId)).toEqual([adaId]);
    expect(await plans.activePlanMeta(staff1)).toMatchObject({ id: march.id, publishedBy: (await staff2.auth.getUser()).data.user!.id });

    await plans.unschedulePlannedRound(staff1, { planId: april.id, expectedUpdatedAt: april.updatedAt });
    expect((await plans.draftPlanMeta(staff1))?.id).toBe(april.id);
    expect((await failure(plans.unschedulePlannedRound(staff1, { planId: may.id, expectedUpdatedAt: may.updatedAt }))).key).toBe(
      "duties.errors.draftExists",
    );

    await plans.deletePlannedRound(staff1, { planId: may.id, expectedUpdatedAt: may.updatedAt });
    expect(await plans.plannedRounds(staff1)).toEqual([]);
    expect((await failure(plans.deletePlannedRound(staff1, { planId: may.id, expectedUpdatedAt: may.updatedAt }))).key).toBe(
      "duties.errors.planChanged",
    );
  });

  test("editPublishedPlan moves a Planned round to another future time, refuses a past one, and notifies nobody", async () => {
    const kitchen = await newDutyType("Kitchen");
    const id = await plans.createDutyPlanDraft(staff1, { title: "June" });
    madePlans.push(id);
    await plans.setDraftStudentDuties(staff1, id, adaId, [kitchen]);
    await plans.schedulePlannedRound(staff1, { publishAt: "2099-06-01T00:00:00Z" });
    const loaded = (await plans.plannedRounds(staff1))[0];
    const assignments = [{ studentId: benId, dutyTypeId: kitchen }];

    expect(
      (await failure(plans.editPublishedPlan(staff1, {
        planId: id, expectedUpdatedAt: loaded.updatedAt, publishedAt: "2000-01-01T00:00:00Z", assignments,
      }))).key,
    ).toBe("duties.errors.plannedRoundNotInFuture");

    const edited = await plans.editPublishedPlan(staff1, {
      planId: id, expectedUpdatedAt: loaded.updatedAt, publishedAt: "2099-06-02T00:00:00Z", assignments,
    });
    expect(edited).toEqual({ changed: true, changedStudents: [] });
    expect(Date.parse((await plans.plannedRounds(staff1))[0].publishedAt!)).toBe(Date.parse("2099-06-02T00:00:00Z"));
  });

  test("plannedRoundDetails and plannedRoundByPublicId load Planned rounds with assignments and their Students, a deactivated one included", async () => {
    const kitchen = await newDutyType("Kitchen");
    const id = await plans.createDutyPlanDraft(staff1, { title: "Planned detail" });
    madePlans.push(id);
    await plans.setDraftStudentDuties(staff1, id, adaId, [kitchen]);
    await plans.setDraftStudentDuties(staff1, id, benId, [kitchen]);
    await plans.schedulePlannedRound(staff1, { publishAt: "2099-09-01T00:00:00Z" });
    await fx.db.from("students").update({ is_active: false }).eq("id", benId);

    const details = await plans.plannedRoundDetails(staff1);
    expect(details.planned.map((p) => [p.plan.id, p.assignments.length])).toEqual([[id, 2]]);
    expect(details.students.map((s) => [s.id, s.isActive]).sort()).toEqual([[adaId, true], [benId, false]].sort());

    const meta = details.planned[0].plan;
    const one = await plans.plannedRoundByPublicId(staff1, meta.publicId);
    expect(one?.plan.id).toBe(id);
    expect(one?.assignments).toHaveLength(2);
    expect(one?.students.map((s) => s.id).sort()).toEqual([adaId, benId].sort());

    expect(await plans.plannedRoundByPublicId(studentClient, meta.publicId)).toBeNull();
    expect(await plans.plannedRoundDetails(studentClient)).toEqual({ planned: [], students: [] });
    const archivedPublicId = (await plans.archivedPlans(staff1))[0]?.plan.publicId;
    if (archivedPublicId) expect(await plans.plannedRoundByPublicId(staff1, archivedPublicId)).toBeNull();
  });

  test("discarding a draft leaves the active plan untouched", async () => {
    const kitchen = await newDutyType("Kitchen discard");
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Live" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    const draft = await plans.createDutyPlanDraft(staff1, { title: "Abandoned" });
    madePlans.push(draft);
    await plans.discardDutyPlanDraft(staff2, draft);

    expect(await plans.draftPlan(staff1)).toBeNull();
    expect((await plans.activePlanMeta(staff1))?.id).toBe(plan1);
  });

  test("recordPastRound inserts an archived round before the active plan, renumbers later rounds and leaves the draft and active plan untouched", async () => {
    const kitchen = await newDutyType("Kitchen past");
    const tea = await newDutyType("Tea past");

    const live = await plans.createDutyPlanDraft(staff1, { title: "Live" });
    madePlans.push(live);
    await plans.setDraftStudentDuties(staff1, live, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);
    const activeBefore = await plans.activePlanMeta(staff1);

    const draft = await plans.createDutyPlanDraft(staff2, { title: "Next" });
    madePlans.push(draft);
    await plans.setDraftStudentDuties(staff2, draft, benId, [tea]);
    const draftBefore = await plans.draftPlan(staff1);

    const roundsBefore = await plans.publishedRounds(staff1);
    const liveRoundBefore = roundsBefore.rounds.find((r) => r.plan.id === live)!.roundNumber;

    const publishedAt = new Date(Date.parse(activeBefore!.publishedAt!) - 86_400_000).toISOString();
    const { id: pastId, publicId: pastPublicId } = await plans.recordPastRound(staff1, {
      title: "  Spring term  ",
      publishedAt,
      assignments: [
        { studentId: adaId, dutyTypeId: tea },
        { studentId: benId, dutyTypeId: kitchen },
        { studentId: benId, dutyTypeId: tea },
        { studentId: benId, dutyTypeId: tea },
      ],
    });
    madePlans.push(pastId);
    expect(pastPublicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);

    // It is an ordinary archived plan, published by the caller at the chosen time.
    const past = await plans.archivedPlan(staff1, pastId);
    expect(past?.plan).toMatchObject({
      publicId: pastPublicId,
      status: "archived",
      title: "Spring term",
      publishedBy: staff1Id,
    });
    expect(Date.parse(past!.plan.publishedAt!)).toBe(Date.parse(publishedAt));
    expect(past?.assignments).toHaveLength(3);
    expect(past?.assignments).toEqual(
      expect.arrayContaining([
        { studentId: adaId, dutyTypeId: tea },
        { studentId: benId, dutyTypeId: kitchen },
        { studentId: benId, dutyTypeId: tea },
      ]),
    );

    // It slots in right before the active plan, which moves one round number up, and it counts
    // as a published round (the Round matrix, Fairness tally and fair-assign all read these).
    const roundsAfter = await plans.publishedRounds(staff1);
    const pastRound = roundsAfter.rounds.find((r) => r.plan.id === pastId)!;
    const liveRound = roundsAfter.rounds.find((r) => r.plan.id === live)!;
    expect(liveRound.roundNumber).toBe(liveRoundBefore + 1);
    expect(pastRound.roundNumber).toBe(liveRound.roundNumber - 1);
    expect((await plans.archivedPlans(staff1)).find((a) => a.plan.id === pastId)?.roundNumber).toBe(
      pastRound.roundNumber,
    );

    // The shared draft and the active plan are untouched.
    expect(await plans.draftPlan(staff1)).toEqual(draftBefore);
    expect(await plans.activePlanMeta(staff1)).toEqual(activeBefore);
  });

  describe("recordPastRound rejects", () => {
    type Ctx = { kitchen: number; retired: number; activePublishedAt: number | null; activeIso: string | null };
    const HOUR = 3_600_000;

    test.each<{
      name: string;
      withActive: boolean;
      asStudent?: boolean;
      publishedAt: (ctx: Ctx) => number | string;
      assignments: (ctx: Ctx) => { studentId: number; dutyTypeId: number }[];
      key: string;
    }>([
      {
        name: "a publish time equal to the active plan's",
        withActive: true,
        publishedAt: (c) => c.activeIso!,
        assignments: (c) => [{ studentId: adaId, dutyTypeId: c.kitchen }],
        key: "duties.errors.pastRoundTooLate",
      },
      {
        name: "a publish time after the active plan's",
        withActive: true,
        publishedAt: (c) => c.activePublishedAt! + HOUR,
        assignments: (c) => [{ studentId: adaId, dutyTypeId: c.kitchen }],
        key: "duties.errors.pastRoundTooLate",
      },
      {
        name: "a publish time in the future when no plan is active",
        withActive: false,
        publishedAt: () => Date.now() + HOUR,
        assignments: (c) => [{ studentId: adaId, dutyTypeId: c.kitchen }],
        key: "duties.errors.pastRoundTooLate",
      },
      {
        name: "an empty assignment set",
        withActive: true,
        publishedAt: (c) => c.activePublishedAt! - HOUR,
        assignments: () => [],
        key: "duties.errors.pastRoundEmpty",
      },
      {
        // Inactive Students and retired Duty types share one check.
        name: "an inactive Student or a retired Duty type",
        withActive: true,
        publishedAt: (c) => c.activePublishedAt! - HOUR,
        assignments: (c) => [
          { studentId: adaId, dutyTypeId: c.kitchen },
          { studentId: inactiveId, dutyTypeId: c.retired },
        ],
        key: "duties.errors.pastRoundCannotAssign",
      },
      {
        name: "a Student account",
        withActive: true,
        asStudent: true,
        publishedAt: (c) => c.activePublishedAt! - HOUR,
        assignments: (c) => [{ studentId: adaId, dutyTypeId: c.kitchen }],
        key: "errors.forbidden",
      },
    ])("$name, writing nothing", async ({ withActive, asStudent, publishedAt, assignments, key }) => {
      const kitchen = await newDutyType("Kitchen reject");
      const retired = await newDutyType("Retired reject");
      await catalog.retireDutyType(admin, retired, true);

      if (withActive) {
        const live = await plans.createDutyPlanDraft(staff1, { title: "Live" });
        madePlans.push(live);
        await plans.setDraftStudentDuties(staff1, live, adaId, [kitchen]);
        await plans.publishDutyPlanDraft(staff1);
      }
      const active = await plans.activePlanMeta(staff1);
      const ctx: Ctx = {
        kitchen,
        retired,
        activePublishedAt: active ? Date.parse(active.publishedAt!) : null,
        activeIso: active?.publishedAt ?? null,
      };
      const at = publishedAt(ctx);
      const before = await plans.publishedRounds(staff1);

      const error = await failure(
        plans.recordPastRound(asStudent ? studentClient : staff1, {
          title: "Rejected",
          publishedAt: typeof at === "string" ? at : new Date(at).toISOString(),
          assignments: assignments(ctx),
        }),
      );
      expect(error.key).toBe(key);
      expect((await plans.publishedRounds(staff1)).rounds.map((r) => r.plan.id)).toEqual(
        before.rounds.map((r) => r.plan.id),
      );
    });
  });

  test("publishedRounds populates active students for Staff even before any plan is published, while blocking Student accounts", async () => {
    const data = await plans.publishedRounds(staff1, { pageSize: 2 });
    expect(data.students.find((s) => s.id === adaId)).toMatchObject({
      isActive: true,
      groupIds: expect.arrayContaining([groupId]),
    });
    expect(data.students.some((s) => s.id === inactiveId)).toBe(false);
    expect(await plans.publishedRounds(studentClient)).toEqual({ rounds: [], students: [] });
  });

  test("draftWorkspace loads the open draft, published rounds, and every Student the draft names, including one deactivated after being assigned", async () => {
    expect(await plans.draftWorkspace(staff1)).toBeNull();

    const kitchen = await newDutyType("Kitchen workspace");
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Published" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    const draftId = await plans.createDutyPlanDraft(staff1, { title: "Next round" });
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff1, draftId, cyId, [kitchen]);
    // Cy is now named only by the open draft and no longer active: publish would refuse.
    await fx.db.from("students").update({ is_active: false }).eq("id", cyId);

    const workspace = await plans.draftWorkspace(staff1, { pageSize: 2 });

    expect(workspace?.draft.plan).toMatchObject({ id: draftId, status: "draft", title: "Next round" });
    expect(workspace?.draft.assignments).toEqual([{ dutyTypeId: kitchen, studentId: cyId }]);
    expect(workspace?.rounds.map((r) => r.plan.id)).toContain(plan1);
    expect(workspace?.rounds.map((r) => r.plan.id)).not.toContain(draftId);
    expect(workspace?.students.find((s) => s.id === cyId)).toMatchObject({ isActive: false });
    expect(workspace?.students.find((s) => s.id === adaId)).toMatchObject({
      isActive: true,
      groupIds: expect.arrayContaining([groupId]),
    });
    // An inactive Student named by no plan stays out.
    expect(workspace?.students.some((s) => s.id === inactiveId)).toBe(false);

    expect(await plans.draftWorkspace(studentClient)).toBeNull();
  });

  test("latestPublishedRound is the active plan, else the newest archived one, with its round number", async () => {
    // The same plan and number as `latestRound` over every published round.
    const fromAllRounds = async () => {
      const latest = latestRound((await plans.publishedRounds(staff1)).rounds);
      return latest ? { id: latest.plan.id, roundNumber: latest.roundNumber } : null;
    };
    const latest = async () => {
      const round = await plans.latestPublishedRound(staff1);
      return round ? { id: round.plan.id, roundNumber: round.roundNumber } : null;
    };
    const kitchen = await newDutyType("Kitchen latest");
    const now = Date.now();
    const past = async (title: string, minutesAgo: number) => {
      const { id } = await plans.recordPastRound(staff1, {
        title,
        publishedAt: new Date(now - minutesAgo * 60_000).toISOString(),
        assignments: [{ studentId: benId, dutyTypeId: kitchen }],
      });
      madePlans.push(id);
      return id;
    };
    expect(await latest()).toEqual(await fromAllRounds());

    await past("Older", 30);
    const newer = await past("Newer", 20);
    expect((await latest())?.id).toBe(newer);
    expect(await latest()).toEqual(await fromAllRounds());

    const live = await plans.createDutyPlanDraft(staff1, { title: "Live" });
    madePlans.push(live);
    await plans.setDraftStudentDuties(staff1, live, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);
    await past("Oldest", 60);
    expect(await plans.latestPublishedRound(staff1)).toMatchObject({ plan: { id: live, status: "active", title: "Live" } });
    expect(await latest()).toEqual(await fromAllRounds());

    expect(await plans.latestPublishedRound(studentClient)).toBeNull();
  });

  test("draftPlanMeta and activePlanMeta read the open draft's and the active plan's metadata, and nothing for Student accounts", async () => {
    expect(await plans.draftPlanMeta(staff1)).toBeNull();
    expect(await plans.activePlanMeta(staff1)).toBeNull();

    const kitchen = await newDutyType("Kitchen meta");
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Live round" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);
    const draftId = await plans.createDutyPlanDraft(staff2, { title: "Upcoming" });
    madePlans.push(draftId);

    expect(await plans.draftPlanMeta(staff1)).toMatchObject({ id: draftId, status: "draft", title: "Upcoming" });
    expect(await plans.activePlanMeta(staff1)).toMatchObject({
      id: plan1,
      status: "active",
      title: "Live round",
      publishedBy: staff1Id,
      publishedByName: "Test staff",
    });

    expect(await plans.draftPlanMeta(studentClient)).toBeNull();
    expect(await plans.activePlanMeta(studentClient)).toBeNull();
  });

  test("retiring a Duty type reports counts, clears active & draft while keeping archived intact, and blocks delete when in use", async () => {
    const kitchen = await newDutyType("Kitchen retire");
    const tea = await newDutyType("Tea retire");

    // Publish plan1 with Ada on Kitchen + Tea, then publish plan2 with Ada on Kitchen + Tea so plan1 is archived.
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Archived" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen, tea]);
    await plans.publishDutyPlanDraft(staff1);

    const plan2 = await plans.createDutyPlanDraft(staff1, { copyFromPlanId: plan1, title: "Active" });
    madePlans.push(plan2);
    await plans.setDraftStudentDuties(staff1, plan2, benId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    const draft3 = await plans.createDutyPlanDraft(staff1, { copyFromPlanId: plan2, title: "Draft" });
    madePlans.push(draft3);

    // Assignment counts helper reports exact active and draft counts for Settings confirmation.
    const counts = await catalog.dutyTypeAssignmentCounts(admin);
    expect(counts[kitchen]).toEqual({ active: 2, draft: 2 });
    expect(counts[tea]).toEqual({ active: 1, draft: 1 });

    // Deleting a Duty type used in any plan fails with duties.errors.inUse.
    expect((await failure(catalog.deleteDutyType(admin, kitchen))).key).toBe("duties.errors.inUse");

    // Retiring Kitchen clears active (2) and draft (2), returns Ada (remaining: Tea) & Ben (remaining: []),
    // and leaves archived plan1 intact.
    const res = await catalog.retireDutyType(admin, kitchen, true);
    expect(res.activeCleared).toBe(2);
    expect(res.draftCleared).toBe(2);
    expect(res.affectedStudents).toHaveLength(2);
    expect(res.affectedStudents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ studentId: adaId, dutyTypeIds: [tea] }),
        expect.objectContaining({ studentId: benId, dutyTypeIds: [] }),
      ]),
    );

    const { data: archivedRows } = await fx.db
      .from("duty_assignments")
      .select("duty_type_id, student_id")
      .eq("duty_plan_id", plan1);
    expect(archivedRows).toContainEqual({ duty_type_id: kitchen, student_id: adaId });

    // Even after retiring (and clearing active & draft), delete is still blocked because archived plan1 uses it!
    expect((await failure(catalog.deleteDutyType(admin, kitchen))).key).toBe("duties.errors.inUse");
  });

  test("Student accounts have zero access to duty_plans, duty_assignments, and plan RPCs", async () => {
    const kitchen = await newDutyType("Private chore");
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Active" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    expect(await plans.activePlanMeta(studentClient)).toBeNull();
    expect(await plans.draftPlan(studentClient)).toBeNull();
    expect(await plans.hasOpenDraft(studentClient)).toBe(false);
    expect(await plans.activePlanCoverage(studentClient)).toBeNull();
    expect((await failure(plans.createDutyPlanDraft(studentClient))).key).toBe("errors.forbidden");
    expect((await failure(plans.publishDutyPlanDraft(studentClient))).key).toBe("errors.forbidden");
  });

  test("archivedPlans lists archived plans newest-first with round numbers & counts, excludes draft/active, and archivedPlan returns self-contained detail", async () => {
    const kitchen = await newDutyType("Kitchen archive");
    const tea = await newDutyType("Tea archive");

    // Plan 1: Ada -> Kitchen & Tea, Ben -> Tea -> will be archived first.
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Older Plan" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen, tea]);
    await plans.setDraftStudentDuties(staff1, plan1, benId, [tea]);
    await plans.publishDutyPlanDraft(staff1);

    // Plan 2: Ada -> Kitchen -> will be archived second (newer than Plan 1).
    const plan2 = await plans.createDutyPlanDraft(staff2, { title: null });
    madePlans.push(plan2);
    await plans.setDraftStudentDuties(staff2, plan2, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff2);

    // Plan 3: active plan (must NOT appear in archive).
    const plan3 = await plans.createDutyPlanDraft(staff1, { title: "Current Active" });
    madePlans.push(plan3);
    await plans.setDraftStudentDuties(staff1, plan3, cyId, [tea]);
    await plans.publishDutyPlanDraft(staff1);

    // Plan 4: open draft (must NOT appear in archive).
    const draft4 = await plans.createDutyPlanDraft(staff1, { title: "Open Draft" });
    madePlans.push(draft4);

    // Deactivate Ben and retire Kitchen after archiving.
    await fx.db.from("students").update({ is_active: false }).eq("id", benId);
    await catalog.retireDutyType(admin, kitchen, true);

    const allArchived = await plans.archivedPlans(staff1, { pageSize: 2 });
    const ours = allArchived.filter((item) => [plan1, plan2, plan3, draft4].includes(item.plan.id));
    expect(ours.map((item) => item.plan.id)).toEqual([plan2, plan1]);
    expect(ours[0].roundNumber).toBe(ours[1].roundNumber + 1);

    // Plan 2: untitled, 1 duty type (retired Kitchen still preserved in archive), 1 active student (Ada).
    expect(ours[0].plan.publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    expect(ours[0]).toMatchObject({
      plan: { id: plan2, status: "archived", title: null, publishedByName: "Test staff" },
      coveredDutyTypeCount: 1,
      assignedStudentCount: 1,
      assignedActiveStudentCount: 1,
    });

    // Plan 1: 2 duty types (Kitchen + Tea), 2 assigned students (Ada active, Ben inactive -> 1 active).
    expect(ours[1].plan.publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    expect(ours[1].plan.publicId).not.toBe(ours[0].plan.publicId);
    expect(ours[1]).toMatchObject({
      plan: { id: plan1, status: "archived", title: "Older Plan", publishedBy: staff1Id, publishedByName: "Test staff" },
      coveredDutyTypeCount: 2,
      assignedStudentCount: 2,
      assignedActiveStudentCount: 1,
    });

    // archivedPlan returns detail (including roundNumber and assigned students) only for archived IDs.
    const detail1 = await plans.archivedPlan(staff1, plan1, { pageSize: 2 });
    expect(detail1?.plan.id).toBe(plan1);
    expect(detail1?.plan.publicId).toBe(ours[1].plan.publicId);
    expect(detail1?.roundNumber).toBe(ours[1].roundNumber);
    expect(detail1?.assignments).toEqual(
      expect.arrayContaining([
        { dutyTypeId: kitchen, studentId: adaId },
        { dutyTypeId: tea, studentId: adaId },
        { dutyTypeId: tea, studentId: benId },
      ]),
    );
    expect(detail1?.students.find((s) => s.id === adaId)).toMatchObject({
      isActive: true,
      groupIds: expect.arrayContaining([groupId]),
    });
    expect(detail1?.students.find((s) => s.id === benId)).toMatchObject({
      isActive: false,
      groupIds: expect.arrayContaining([groupId]),
    });
    expect(await plans.archivedPlan(staff1, plan3)).toBeNull();
    expect(await plans.archivedPlan(staff1, draft4)).toBeNull();
    expect(await plans.archivedPlan(staff1, 999_999_999)).toBeNull();

    // archivedPlanByPublicId resolves archived plans by publicId and returns null for active/draft/invalid/missing/non-staff.
    const byPublicId = await plans.archivedPlanByPublicId(staff1, detail1!.plan.publicId, { pageSize: 2 });
    expect(byPublicId).toEqual(detail1);
    const activeMeta = await plans.activePlanMeta(staff1);
    const draftMeta = await plans.draftPlanMeta(staff1);
    expect(activeMeta?.publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    expect(draftMeta?.publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    expect(await plans.archivedPlanByPublicId(staff1, activeMeta!.publicId)).toBeNull();
    expect(await plans.archivedPlanByPublicId(staff1, draftMeta!.publicId)).toBeNull();
    expect(await plans.archivedPlanByPublicId(staff1, "zzzzzz")).toBeNull();
    expect(await plans.archivedPlanByPublicId(staff1, String(plan1))).toBeNull();
    expect(await plans.archivedPlanByPublicId(staff1, detail1!.plan.publicId.toUpperCase())).toBeNull();
    expect(await plans.archivedPlanByPublicId(staff1, "abc12")).toBeNull();
    expect(await plans.archivedPlanByPublicId(staff1, "i12345")).toBeNull();
    expect(await plans.archivedPlanByPublicId(studentClient, detail1!.plan.publicId)).toBeNull();

    // Copying archived plan1 while draft4 is open fails with draftExists.
    expect((await failure(plans.createDutyPlanDraft(staff2, { copyFromPlanId: plan1 }))).key).toBe(
      "duties.errors.draftExists",
    );

    // After discarding draft4, copying archived plan1 skips retired Kitchen and inactive Ben, keeping only Ada -> Tea.
    await plans.discardDutyPlanDraft(staff1, draft4);
    const copiedDraft = await plans.createDutyPlanDraft(staff2, { copyFromPlanId: plan1 });
    madePlans.push(copiedDraft);
    const copiedDetail = await plans.draftPlan(staff2);
    expect(copiedDetail?.assignments).toEqual([{ dutyTypeId: tea, studentId: adaId }]);

    // Student account sees zero archived plans and cannot read archived plan detail or copy it.
    expect(await plans.archivedPlans(studentClient)).toEqual([]);
    expect(await plans.archivedPlan(studentClient, plan1)).toBeNull();
    expect((await failure(plans.createDutyPlanDraft(studentClient, { copyFromPlanId: plan1 }))).key).toBe(
      "errors.forbidden",
    );
  });

  test("publishedRounds loads all published plans chronologically (#1..#N) with paginated assignments and required students, while blocking Student accounts", async () => {
    const kitchen = await newDutyType("Kitchen rounds");
    const tea = await newDutyType("Tea rounds");

    // Round 1 (archived): Ada -> Kitchen, Ben -> Tea
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Round One" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen]);
    await plans.setDraftStudentDuties(staff1, plan1, benId, [tea]);
    await plans.publishDutyPlanDraft(staff1);

    // Round 2 (archived): Ada -> Tea, Cy -> Kitchen
    const plan2 = await plans.createDutyPlanDraft(staff2, { title: null });
    madePlans.push(plan2);
    await plans.setDraftStudentDuties(staff2, plan2, adaId, [tea]);
    await plans.setDraftStudentDuties(staff2, plan2, cyId, [kitchen]);
    await plans.publishDutyPlanDraft(staff2);

    // Round 3 (active): Ada -> Tea
    const plan3 = await plans.createDutyPlanDraft(staff1, { title: "Active Round" });
    madePlans.push(plan3);
    await plans.setDraftStudentDuties(staff1, plan3, adaId, [tea]);
    await plans.publishDutyPlanDraft(staff1);

    // Open draft (must be excluded from publishedRounds)
    const draft4 = await plans.createDutyPlanDraft(staff1, { title: "Open Draft" });
    madePlans.push(draft4);

    // Force identical published_at on plan1 & plan2 to verify id asc tie-breaking.
    const sameTime = "2026-10-01T10:00:00.000Z";
    await fx.db.from("duty_plans").update({ published_at: sameTime }).in("id", [plan1, plan2]);

    // Deactivate Ben (only on archived plan1) and retire Kitchen (still preserved on archived plan1 & plan2).
    await fx.db.from("students").update({ is_active: false }).eq("id", benId);
    await catalog.retireDutyType(admin, kitchen, true);

    // Test with a small pageSize (2) to exercise multi-page PostgREST range pagination against real DB.
    const data = await plans.publishedRounds(staff1, { pageSize: 2 });

    // Sequential round numbers 1..N across all published plans.
    expect(data.rounds.map((r) => r.roundNumber)).toEqual(data.rounds.map((_, idx) => idx + 1));
    expect(data.rounds.map((r) => r.plan.id)).not.toContain(draft4);

    const ours = data.rounds.filter((r) => [plan1, plan2, plan3].includes(r.plan.id));
    expect(ours.map((r) => r.plan.id)).toEqual([plan1, plan2, plan3]);
    expect(ours[0].roundNumber).toBeLessThan(ours[1].roundNumber);
    expect(ours[1].roundNumber).toBeLessThan(ours[2].roundNumber);
    expect(ours.map((r) => r.plan.status)).toEqual(["archived", "archived", "active"]);

    // All assignments (including retired Kitchen on archived plans) are loaded without truncation.
    expect(ours[0].assignments).toEqual(
      expect.arrayContaining([
        { dutyTypeId: kitchen, studentId: adaId },
        { dutyTypeId: tea, studentId: benId },
      ]),
    );
    expect(ours[0].assignments).toHaveLength(2);
    expect(ours[1].assignments).toEqual(
      expect.arrayContaining([
        { dutyTypeId: tea, studentId: adaId },
        { dutyTypeId: kitchen, studentId: cyId },
      ]),
    );
    expect(ours[1].assignments).toHaveLength(2);
    expect(ours[2].assignments).toEqual([{ dutyTypeId: tea, studentId: adaId }]);

    // Required Students: active Ada & Cy and historical inactive Ben; never-assigned inactive Dana is left out.
    const adaRow = data.students.find((s) => s.id === adaId);
    const benRow = data.students.find((s) => s.id === benId);

    expect(adaRow).toMatchObject({ isActive: true, groupIds: expect.arrayContaining([groupId]) });
    expect(benRow).toMatchObject({ isActive: false, groupIds: expect.arrayContaining([groupId]) });
    expect(data.students.some((s) => s.id === inactiveId)).toBe(false);

    // archivedPlans and archivedPlan report the exact same chronological round numbers.
    const archivedList = await plans.archivedPlans(staff1, { pageSize: 2 });
    expect(archivedList.find((item) => item.plan.id === plan1)?.roundNumber).toBe(ours[0].roundNumber);
    expect(archivedList.find((item) => item.plan.id === plan2)?.roundNumber).toBe(ours[1].roundNumber);
    expect((await plans.archivedPlan(staff1, plan1, { pageSize: 2 }))?.roundNumber).toBe(
      ours[0].roundNumber,
    );

    // Student accounts see zero published rounds and zero students via RLS.
    expect(await plans.publishedRounds(studentClient)).toEqual({ rounds: [], students: [] });
  });

  test("deleteArchivedPlan removes an archived plan and its assignments, renumbers later rounds, and drops it from the rounds Fairness and fair-assign count", async () => {
    const kitchen = await newDutyType("Kitchen delete");
    const tea = await newDutyType("Tea delete");

    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Kept Round" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    const plan2 = await plans.createDutyPlanDraft(staff1, { title: "Wrong Round" });
    madePlans.push(plan2);
    await plans.setDraftStudentDuties(staff1, plan2, adaId, [tea]);
    await plans.setDraftStudentDuties(staff1, plan2, benId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    const plan3 = await plans.createDutyPlanDraft(staff1, { title: "Current Round" });
    madePlans.push(plan3);
    await plans.setDraftStudentDuties(staff1, plan3, cyId, [tea]);
    await plans.publishDutyPlanDraft(staff1);

    const roundOf = (data: plans.PublishedRoundsData, id: number) =>
      data.rounds.find((r) => r.plan.id === id)?.roundNumber;
    const before = await plans.publishedRounds(staff1);
    const wrong = await plans.archivedPlan(staff1, plan2);

    await plans.deleteArchivedPlan(staff1, { planId: plan2, expectedUpdatedAt: wrong!.plan.updatedAt });

    expect(await plans.archivedPlan(staff1, plan2)).toBeNull();
    const after = await plans.publishedRounds(staff1);
    expect(after.rounds.map((r) => r.plan.id)).not.toContain(plan2);
    expect(after.rounds.map((r) => r.roundNumber)).toEqual(after.rounds.map((_, idx) => idx + 1));
    expect(roundOf(after, plan1)).toBe(roundOf(before, plan1));
    expect(roundOf(after, plan3)).toBe(roundOf(before, plan3)! - 1);
    expect((await plans.archivedPlans(staff1)).map((item) => item.plan.id)).not.toContain(plan2);
    const { data: leftovers } = await fx.db.from("duty_assignments").select("id").eq("duty_plan_id", plan2);
    expect(leftovers).toEqual([]);
  });

  test.each([
    { refused: "the active plan", target: "active", caller: "staff", key: "duties.errors.onlyArchivedDeletable" },
    { refused: "the open draft", target: "draft", caller: "staff", key: "duties.errors.onlyArchivedDeletable" },
    { refused: "a stale expectedUpdatedAt", target: "changed", caller: "staff", key: "duties.errors.planChanged" },
    { refused: "a Student account", target: "archived", caller: "student", key: "errors.forbidden" },
  ] as const)("deleteArchivedPlan refuses $refused without changing anything", async ({ target, caller, key }) => {
    const kitchen = await newDutyType("Kitchen keep");

    const archivedId = await plans.createDutyPlanDraft(staff1, { title: "Archived keep" });
    madePlans.push(archivedId);
    await plans.setDraftStudentDuties(staff1, archivedId, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    const activeId = await plans.createDutyPlanDraft(staff1, { title: "Active keep" });
    madePlans.push(activeId);
    await plans.setDraftStudentDuties(staff1, activeId, benId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    const draftId = await plans.createDutyPlanDraft(staff1, { title: "Draft keep" });
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff1, draftId, cyId, [kitchen]);

    const planId = { active: activeId, draft: draftId, changed: archivedId, archived: archivedId }[target];
    const { data: loaded } = await fx.db.from("duty_plans").select("updated_at").eq("id", planId).single();
    if (target === "changed") {
      // Someone else changed the plan after this page loaded it.
      await fx.db.from("duty_plans").update({ title: "Archived keep (fixed)" }).eq("id", archivedId);
    }

    const snapshot = async () => {
      const [{ data: planRows }, { data: assignmentRows }] = await Promise.all([
        fx.db.from("duty_plans").select("id, status, title, updated_at").in("id", [archivedId, activeId, draftId]).order("id"),
        fx.db.from("duty_assignments").select("id").in("duty_plan_id", [archivedId, activeId, draftId]).order("id"),
      ]);
      return { planRows, assignmentRows };
    };
    const before = await snapshot();

    const client = caller === "student" ? studentClient : staff1;
    const error = await failure(plans.deleteArchivedPlan(client, { planId, expectedUpdatedAt: loaded!.updated_at }));
    expect(error.key).toBe(key);
    expect(await snapshot()).toEqual(before);
  });

  test("editPublishedPlan changes an archived plan's title, publish time and assignments, keeps inactive and retired entries until removed, and renumbers the rounds", async () => {
    const kitchen = await newDutyType("Kitchen edit");
    const tea = await newDutyType("Tea edit");
    const old = await newDutyType("Old edit");

    const first = await plans.createDutyPlanDraft(staff1, { title: "First" });
    madePlans.push(first);
    await plans.setDraftStudentDuties(staff1, first, cyId, [tea]);
    await plans.publishDutyPlanDraft(staff1);

    const wrong = await plans.createDutyPlanDraft(staff1, { title: "Wrongly entered" });
    madePlans.push(wrong);
    await plans.setDraftStudentDuties(staff1, wrong, adaId, [kitchen, old]);
    await plans.setDraftStudentDuties(staff1, wrong, benId, [tea]);
    await plans.setDraftStudentDuties(staff1, wrong, cyId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    const live = await plans.createDutyPlanDraft(staff1, { title: "Live" });
    madePlans.push(live);
    await plans.setDraftStudentDuties(staff1, live, adaId, [tea]);
    await plans.publishDutyPlanDraft(staff1);
    const draft = await plans.createDutyPlanDraft(staff1, { title: "Next" });
    madePlans.push(draft);
    await plans.setDraftStudentDuties(staff1, draft, cyId, [tea]);

    // Since then, "Old" was retired and Ben left; the archived plan still names both.
    await catalog.retireDutyType(admin, old, true);
    await fx.db.from("students").update({ is_active: false }).eq("id", benId);

    const roundOf = (data: plans.PublishedRoundsData, id: number) =>
      data.rounds.find((r) => r.plan.id === id)!.roundNumber;
    const roundsBefore = await plans.publishedRounds(staff1);
    const loaded = await plans.archivedPlan(staff1, wrong);
    const firstMeta = await plans.archivedPlan(staff1, first);
    const activeBefore = await plans.activePlanMeta(staff1);
    const draftBefore = await plans.draftPlan(staff1);

    // Move it before "First", rename it, drop Cy, give Ada Tea as well; keep Ada's Old and Ben's Tea.
    const publishedAt = new Date(Date.parse(firstMeta!.plan.publishedAt!) - 86_400_000).toISOString();
    const result = await plans.editPublishedPlan(staff2, {
      planId: wrong,
      expectedUpdatedAt: loaded!.plan.updatedAt,
      title: "  Corrected round ",
      publishedAt,
      assignments: [
        { studentId: adaId, dutyTypeId: kitchen },
        { studentId: adaId, dutyTypeId: old },
        { studentId: adaId, dutyTypeId: tea },
        { studentId: benId, dutyTypeId: tea },
      ],
    });
    expect(result).toEqual({ changed: true, changedStudents: [] });

    const edited = await plans.archivedPlan(staff1, wrong);
    expect(edited?.plan).toMatchObject({ status: "archived", title: "Corrected round" });
    expect(Date.parse(edited!.plan.publishedAt!)).toBe(Date.parse(publishedAt));
    expect(edited!.plan.updatedAt).not.toBe(loaded!.plan.updatedAt);
    expect(edited?.assignments).toHaveLength(4);
    expect(edited?.assignments).toEqual(
      expect.arrayContaining([
        { studentId: adaId, dutyTypeId: kitchen },
        { studentId: adaId, dutyTypeId: old },
        { studentId: adaId, dutyTypeId: tea },
        { studentId: benId, dutyTypeId: tea },
      ]),
    );

    // Round numbers follow the new publish time: it swaps places with "First".
    const roundsAfter = await plans.publishedRounds(staff1);
    expect(roundOf(roundsAfter, wrong)).toBe(roundOf(roundsBefore, first));
    expect(roundOf(roundsAfter, first)).toBe(roundOf(roundsBefore, wrong));
    expect(roundOf(roundsAfter, live)).toBe(roundOf(roundsBefore, live));

    // The active plan and the shared draft are untouched.
    expect(await plans.activePlanMeta(staff1)).toEqual(activeBefore);
    expect(await plans.draftPlan(staff1)).toEqual(draftBefore);

    // The kept inactive and retired entries can be removed afterwards.
    await plans.editPublishedPlan(staff1, {
      planId: wrong,
      expectedUpdatedAt: edited!.plan.updatedAt,
      assignments: [
        { studentId: adaId, dutyTypeId: kitchen },
        { studentId: adaId, dutyTypeId: tea },
      ],
    });
    const trimmed = await plans.archivedPlan(staff1, wrong);
    expect(trimmed?.plan.title).toBe("Corrected round");
    expect(trimmed?.assignments).toEqual(
      expect.arrayContaining([
        { studentId: adaId, dutyTypeId: kitchen },
        { studentId: adaId, dutyTypeId: tea },
      ]),
    );
    expect(trimmed?.assignments).toHaveLength(2);
  });

  test("editPublishedPlan edits the active plan in place while a draft is open, keeping its publish time and round and leaving the draft untouched", async () => {
    const kitchen = await newDutyType("Kitchen active");
    const tea = await newDutyType("Tea active");

    const earlier = await plans.createDutyPlanDraft(staff1, { title: "Earlier" });
    madePlans.push(earlier);
    await plans.setDraftStudentDuties(staff1, earlier, cyId, [tea]);
    await plans.publishDutyPlanDraft(staff1);

    const live = await plans.createDutyPlanDraft(staff1, { title: "Liev" });
    madePlans.push(live);
    await plans.setDraftStudentDuties(staff1, live, adaId, [kitchen]);
    await plans.setDraftStudentDuties(staff1, live, benId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);
    const draft = await plans.createDutyPlanDraft(staff1, { title: "Next" });
    madePlans.push(draft);
    await plans.setDraftStudentDuties(staff1, draft, cyId, [kitchen]);

    const roundsBefore = await plans.publishedRounds(staff1);
    const draftBefore = await plans.draftPlan(staff1);
    const active = await plans.activePlanMeta(staff1);

    // Passing the stored publish time back unchanged is allowed.
    const result = await plans.editPublishedPlan(staff2, {
      planId: live,
      expectedUpdatedAt: active!.updatedAt,
      title: "Live",
      publishedAt: active!.publishedAt!,
      assignments: [
        { studentId: adaId, dutyTypeId: kitchen },
        { studentId: adaId, dutyTypeId: tea },
        { studentId: cyId, dutyTypeId: tea },
      ],
    });
    expect(result.changed).toBe(true);
    expect(result.changedStudents.map((s) => s.studentId).sort()).toEqual([adaId, benId, cyId].sort());

    const after = await plans.activePlanMeta(staff1);
    expect(after).toMatchObject({ id: live, status: "active", title: "Live", publishedAt: active!.publishedAt });
    expect(after!.updatedAt).not.toBe(active!.updatedAt);
    const roundsAfter = await plans.publishedRounds(staff1);
    expect(roundsAfter.rounds.map((r) => [r.plan.id, r.roundNumber])).toEqual(
      roundsBefore.rounds.map((r) => [r.plan.id, r.roundNumber]),
    );
    const liveRound = roundsAfter.rounds.find((r) => r.plan.id === live)!;
    expect(liveRound.assignments).toHaveLength(3);
    expect(liveRound.assignments).toEqual(
      expect.arrayContaining([
        { studentId: adaId, dutyTypeId: kitchen },
        { studentId: adaId, dutyTypeId: tea },
        { studentId: cyId, dutyTypeId: tea },
      ]),
    );
    expect(await plans.draftPlan(staff1)).toEqual(draftBefore);
  });

  describe("editPublishedPlan refuses", () => {
    type Ctx = { kitchen: number; retired: number; activePublishedAt: string };
    const HOUR = 3_600_000;
    const keep = (c: Ctx) => [{ studentId: adaId, dutyTypeId: c.kitchen }];

    test.each<{
      name: string;
      target: "archived" | "active" | "draft";
      caller?: "student";
      stale?: boolean;
      publishedAt?: (c: Ctx) => string;
      assignments?: (c: Ctx) => { studentId: number; dutyTypeId: number }[];
      key: string;
    }>([
      { name: "the open draft", target: "draft", key: "duties.errors.onlyPublishedEditable" },
      {
        name: "a publish time equal to the active plan's",
        target: "archived",
        publishedAt: (c) => c.activePublishedAt,
        key: "duties.errors.publishTimeTooLate",
      },
      {
        name: "a publish time after the active plan's",
        target: "archived",
        publishedAt: (c) => new Date(Date.parse(c.activePublishedAt) + HOUR).toISOString(),
        key: "duties.errors.publishTimeTooLate",
      },
      {
        name: "a new publish time for the active plan",
        target: "active",
        publishedAt: (c) => new Date(Date.parse(c.activePublishedAt) - HOUR).toISOString(),
        key: "duties.errors.activePublishTimeLocked",
      },
      {
        // Inactive Students and retired Duty types share one check.
        name: "adding an inactive Student or a retired Duty type",
        target: "archived",
        assignments: (c) => [...keep(c), { studentId: inactiveId, dutyTypeId: c.retired }],
        key: "duties.errors.planCannotAssign",
      },
      { name: "a stale expectedUpdatedAt", target: "active", stale: true, key: "duties.errors.planChanged" },
      { name: "a Student account", target: "archived", caller: "student", key: "errors.forbidden" },
    ])("$name without changing anything", async ({ target, caller, stale, publishedAt, assignments, key }) => {
      const kitchen = await newDutyType("Kitchen refuse");
      const retired = await newDutyType("Retired refuse");
      await catalog.retireDutyType(admin, retired, true);

      const archivedId = await plans.createDutyPlanDraft(staff1, { title: "Archived refuse" });
      madePlans.push(archivedId);
      await plans.setDraftStudentDuties(staff1, archivedId, adaId, [kitchen]);
      await plans.publishDutyPlanDraft(staff1);

      const activeId = await plans.createDutyPlanDraft(staff1, { title: "Active refuse" });
      madePlans.push(activeId);
      await plans.setDraftStudentDuties(staff1, activeId, adaId, [kitchen]);
      await plans.publishDutyPlanDraft(staff1);

      const draftId = await plans.createDutyPlanDraft(staff1, { title: "Draft refuse" });
      madePlans.push(draftId);
      await plans.setDraftStudentDuties(staff1, draftId, adaId, [kitchen]);

      const planId = { archived: archivedId, active: activeId, draft: draftId }[target];
      const { data: loaded } = await fx.db.from("duty_plans").select("updated_at").eq("id", planId).single();
      if (stale) {
        // Someone else changed the plan after this page loaded it.
        await fx.db.from("duty_plans").update({ title: "Refuse (fixed)" }).eq("id", planId);
      }
      const ctx: Ctx = { kitchen, retired, activePublishedAt: (await plans.activePlanMeta(staff1))!.publishedAt! };

      const snapshot = async () => {
        const [{ data: planRows }, { data: assignmentRows }] = await Promise.all([
          fx.db.from("duty_plans").select("id, status, title, published_at, updated_at").in("id", [archivedId, activeId, draftId]).order("id"),
          fx.db.from("duty_assignments").select("id").in("duty_plan_id", [archivedId, activeId, draftId]).order("id"),
        ]);
        return { planRows, assignmentRows };
      };
      const before = await snapshot();

      const error = await failure(
        plans.editPublishedPlan(caller === "student" ? studentClient : staff1, {
          planId,
          expectedUpdatedAt: loaded!.updated_at,
          title: "Edited",
          publishedAt: publishedAt?.(ctx),
          assignments: (assignments ?? keep)(ctx),
        }),
      );
      expect(error.key).toBe(key);
      expect(await snapshot()).toEqual(before);
    });
  });

  test("setDraftStudentDuties atomically replaces, sets multiple (deduplicated), clears (including inactive), and validates guards", async () => {
    const kitchen = await newDutyType("Kitchen setter");
    const tea = await newDutyType("Tea setter");
    const hallway = await newDutyType("Hallway setter");

    // Publish an active plan first so we can verify active & archived plans cannot be edited.
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "Published Round" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);

    const draftId = await plans.createDutyPlanDraft(staff1, { title: "Setter Draft" });
    madePlans.push(draftId);

    // 1. Set single duty on Ada and Ben.
    await plans.setDraftStudentDuties(staff1, draftId, adaId, [kitchen]);
    await plans.setDraftStudentDuties(staff2, draftId, benId, [tea]);
    expect((await plans.draftPlan(staff1))?.assignments).toEqual(
      expect.arrayContaining([
        { dutyTypeId: kitchen, studentId: adaId },
        { dutyTypeId: tea, studentId: benId },
      ]),
    );

    // 2. Atomically replace Ada's single duty Kitchen -> Hallway (leaving Ben untouched).
    await plans.setDraftStudentDuties(staff2, draftId, adaId, [hallway]);
    const afterReplace = (await plans.draftPlan(staff1))?.assignments ?? [];
    expect(afterReplace.filter((a) => a.studentId === adaId)).toEqual([
      { dutyTypeId: hallway, studentId: adaId },
    ]);
    expect(afterReplace.filter((a) => a.studentId === benId)).toEqual([
      { dutyTypeId: tea, studentId: benId },
    ]);

    // 3. Set multiple duties with duplicates -> deduplicated cleanly.
    await plans.setDraftStudentDuties(staff1, draftId, adaId, [kitchen, tea, kitchen]);
    const afterMulti = (await plans.draftPlan(staff1))?.assignments ?? [];
    expect(afterMulti.filter((a) => a.studentId === adaId)).toEqual(
      expect.arrayContaining([
        { dutyTypeId: kitchen, studentId: adaId },
        { dutyTypeId: tea, studentId: adaId },
      ]),
    );
    expect(afterMulti.filter((a) => a.studentId === adaId)).toHaveLength(2);

    // 4. Clear Ada via empty array -> 0 assignments for Ada, Ben still intact.
    await plans.setDraftStudentDuties(staff1, draftId, adaId, []);
    const afterClear = (await plans.draftPlan(staff1))?.assignments ?? [];
    expect(afterClear.filter((a) => a.studentId === adaId)).toEqual([]);
    expect(afterClear.filter((a) => a.studentId === benId)).toEqual([
      { dutyTypeId: tea, studentId: benId },
    ]);

    // 5. Deactivate Ben while Ben is on draft: non-empty set rejected atomically, empty [] clears Ben!
    await fx.db.from("students").update({ is_active: false }).eq("id", benId);
    expect(
      (await failure(plans.setDraftStudentDuties(staff1, draftId, benId, [hallway]))).key,
    ).toBe("duties.errors.cannotAssign");
    // Ben's prior assignment stayed intact when the call failed.
    expect(
      ((await plans.draftPlan(staff1))?.assignments ?? []).filter((a) => a.studentId === benId),
    ).toEqual([{ dutyTypeId: tea, studentId: benId }]);

    await plans.setDraftStudentDuties(staff1, draftId, benId, []);
    expect(
      ((await plans.draftPlan(staff1))?.assignments ?? []).filter((a) => a.studentId === benId),
    ).toEqual([]);

    // 6. Reject inactive student on non-empty set.
    expect(
      (await failure(plans.setDraftStudentDuties(staff1, draftId, inactiveId, [tea]))).key,
    ).toBe("duties.errors.cannotAssign");

    // 7. Reject retired duty type atomically, leaving Ada's assignment untouched.
    await plans.setDraftStudentDuties(staff1, draftId, adaId, [tea]);
    await catalog.retireDutyType(admin, hallway, true);
    expect(
      (await failure(plans.setDraftStudentDuties(staff1, draftId, adaId, [tea, hallway]))).key,
    ).toBe("duties.errors.cannotAssign");
    expect(
      ((await plans.draftPlan(staff1))?.assignments ?? []).filter((a) => a.studentId === adaId),
    ).toEqual([{ dutyTypeId: tea, studentId: adaId }]);

    // 8. Reject missing duty type / missing student (errors.invalidSelection).
    expect(
      (await failure(plans.setDraftStudentDuties(staff1, draftId, adaId, [999_999_999]))).key,
    ).toBe("errors.invalidSelection");
    expect(
      (await failure(plans.setDraftStudentDuties(staff1, draftId, 999_999_999, []))).key,
    ).toBe("errors.invalidSelection");

    // 9. Reject active plan and missing plan (duties.errors.noDraft).
    expect(
      (await failure(plans.setDraftStudentDuties(staff1, plan1, adaId, [tea]))).key,
    ).toBe("duties.errors.noDraft");
    expect(
      (await failure(plans.setDraftStudentDuties(staff1, 999_999_999, adaId, []))).key,
    ).toBe("duties.errors.noDraft");

    // 10. Reject Student account (errors.forbidden).
    expect(
      (await failure(plans.setDraftStudentDuties(studentClient, draftId, adaId, [tea]))).key,
    ).toBe("errors.forbidden");
  });

  test("fairAssignUnassignedDraftStudents fills unassigned active students fairly using published history and leaves existing assignments untouched", async () => {
    const kitchen = await newDutyType("Kitchen fair");
    const tea = await newDutyType("Tea fair");
    const retired = await newDutyType("Retired fair");
    await catalog.retireDutyType(admin, retired, true);

    // Publish 2 rounds where Ada held Kitchen twice (2x Kitchen, 0x Tea).
    for (const title of ["Fair R1", "Fair R2"]) {
      const p = await plans.createDutyPlanDraft(staff1, { title });
      madePlans.push(p);
      await plans.setDraftStudentDuties(staff1, p, adaId, [kitchen]);
      await plans.publishDutyPlanDraft(staff1);
    }

    const activeId = (await plans.activePlanMeta(staff1))!.id;

    // Open a new draft and manually assign Cy to Kitchen (coverage: Kitchen=1, Tea=0).
    // Ada (2x Kitchen, 0x Tea) and Ben (0x Kitchen, 0x Tea) are unassigned active students;
    // inactiveId is inactive and must be skipped; retired duty type must be skipped.
    const draftId = await plans.createDutyPlanDraft(staff1, { title: "Fair Draft" });
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff1, draftId, cyId, [kitchen]);

    // Non-draft plan rejected with duties.errors.noDraft; Student account rejected with errors.forbidden.
    expect(
      (await failure(plans.fairAssignUnassignedDraftStudents(staff1, activeId, "last10"))).key,
    ).toBe("duties.errors.noDraft");
    expect(
      (await failure(plans.fairAssignUnassignedDraftStudents(studentClient, draftId, "last10")))
        .key,
    ).toBe("errors.forbidden");

    // Run fair-assign on the open draft.
    const added = await plans.fairAssignUnassignedDraftStudents(staff2, draftId, "last10");

    // Both unassigned active students (Ada, Ben) received an active duty; Cy was not re-added;
    // inactiveId was skipped; no retired duty was used.
    const addedForFixture = added.filter((a) => [adaId, benId, cyId, inactiveId].includes(a.studentId));
    expect(addedForFixture.map((a) => a.studentId).sort((a, b) => a - b)).toEqual(
      [adaId, benId].sort((a, b) => a - b),
    );
    const activeDutyTypeIds = new Set(
      (await catalog.dutyTypes(staff1)).filter((d) => d.retiredAt === null).map((d) => d.id),
    );
    expect(added.every((a) => activeDutyTypeIds.has(a.dutyTypeId) && a.dutyTypeId !== retired)).toBe(
      true,
    );
    // Ada had 2x Kitchen and 0x on other active Duty types (including Tea) -> Ada is not placed on Kitchen.
    const adaAssigned = added.find((a) => a.studentId === adaId);
    expect(adaAssigned).toBeDefined();
    expect(adaAssigned?.dutyTypeId).not.toBe(kitchen);
    expect(activeDutyTypeIds.has(tea)).toBe(true);

    // Live draft persists both the manual assignment (Cy -> Kitchen) and the newly added rows.
    const after = await plans.draftPlan(staff1);
    expect(after?.assignments).toEqual(
      expect.arrayContaining([
        { dutyTypeId: kitchen, studentId: cyId },
        ...addedForFixture,
      ]),
    );
    expect(after?.assignments.some((a) => a.studentId === inactiveId)).toBe(false);

    // Calling again when all active students are assigned is a no-op returning [].
    expect(await plans.fairAssignUnassignedDraftStudents(staff1, draftId, "last10")).toEqual([]);

    // Undo removes exactly what fair-assign added, keeping a Duty added since and the manual one.
    const ada = addedForFixture.find((a) => a.studentId === adaId)!;
    const extra = ada.dutyTypeId === tea ? kitchen : tea;
    await plans.setDraftStudentDuties(staff1, draftId, adaId, [ada.dutyTypeId, extra]);
    expect(
      (await failure(plans.undoFairAssign(studentClient, draftId, added))).key,
    ).toBe("errors.forbidden");
    expect(
      (await failure(plans.undoFairAssign(staff1, activeId, added))).key,
    ).toBe("duties.errors.noDraft");
    await plans.undoFairAssign(staff2, draftId, added);
    const undone = await plans.draftPlan(staff1);
    expect(undone?.assignments.toSorted((a, b) => a.studentId - b.studentId || a.dutyTypeId - b.dutyTypeId)).toEqual(
      [
        { dutyTypeId: kitchen, studentId: cyId },
        { dutyTypeId: extra, studentId: adaId },
      ].toSorted((a, b) => a.studentId - b.studentId || a.dutyTypeId - b.dutyTypeId),
    );

    // A large Facility's fair-assign undoes in one call: thousands of pairs, not one URL filter each.
    await plans.setDraftStudentDuties(staff1, draftId, benId, [kitchen]);
    const many = Array.from({ length: 3000 }, (_, i) => ({ studentId: 900_000_000 + i, dutyTypeId: kitchen }));
    await plans.undoFairAssign(staff1, draftId, [...many, { studentId: benId, dutyTypeId: kitchen }]);
    const afterMany = await plans.draftPlan(staff1);
    expect(afterMany?.assignments.some((a) => a.studentId === benId)).toBe(false);
    expect(afterMany?.assignments).toEqual(expect.arrayContaining([{ dutyTypeId: kitchen, studentId: cyId }]));
  });

  test("fairAssignUnassignedDraftStudents counts Scheduled plans like the Fairness tally does", async () => {
    const tea = await newDutyType("Tea sched");
    const others = (await catalog.dutyTypes(staff1))
      .filter((d) => d.retiredAt === null && d.id !== tea)
      .map((d) => d.id);

    // Nothing published: Ada held every active Duty but Tea, only in Scheduled plans.
    for (const publishAt of ["2099-03-01T00:00:00Z", "2099-03-08T00:00:00Z"]) {
      const p = await plans.createDutyPlanDraft(staff1);
      madePlans.push(p);
      await plans.setDraftStudentDuties(staff1, p, adaId, others);
      await plans.schedulePlannedRound(staff1, { publishAt });
    }

    // Cy holds every other Duty by hand, so Tea is the emptiest and gets a slot.
    const draftId = await plans.createDutyPlanDraft(staff1);
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff1, draftId, cyId, others);
    const added = await plans.fairAssignUnassignedDraftStudents(staff1, draftId, "last10");
    expect(added).toContainEqual({ studentId: adaId, dutyTypeId: tea });
  });

  test("addFairStudentToDuty adds the fairest Student without a Duty, one per press, and Undo removes just that one", async () => {
    const kitchen = await newDutyType("Kitchen plus");
    const tea = await newDutyType("Tea plus");
    const retired = await newDutyType("Retired plus");
    await catalog.retireDutyType(admin, retired, true);
    const rep = await newDutyType("Rep plus", "rep");

    // Ada held Kitchen in the last published plan; Ben never did.
    const r1 = await plans.createDutyPlanDraft(staff1);
    madePlans.push(r1);
    await plans.setDraftStudentDuties(staff1, r1, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff1);
    const activeId = (await plans.activePlanMeta(staff1))!.id;

    // Everyone else active in the Facility already has a Duty, so only Ada and Ben are candidates.
    const draftId = await plans.createDutyPlanDraft(staff1);
    madePlans.push(draftId);
    const { students } = await plans.publishedRounds(staff1);
    const others = students.filter((s) => s.isActive && s.id !== adaId && s.id !== benId);
    await Promise.all(others.map((s) => plans.setDraftStudentDuties(staff1, draftId, s.id, [tea])));

    expect((await failure(plans.addFairStudentToDuty(studentClient, draftId, kitchen, "last10"))).key).toBe(
      "errors.forbidden",
    );
    expect((await failure(plans.addFairStudentToDuty(staff1, activeId, kitchen, "last10"))).key).toBe(
      "duties.errors.noDraft",
    );
    expect((await failure(plans.addFairStudentToDuty(staff1, draftId, retired, "last10"))).key).toBe(
      "duties.errors.cannotAssign",
    );
    expect((await failure(plans.addFairStudentToDuty(staff1, draftId, rep, "last10"))).key).toBe(
      "duties.errors.cannotAssign",
    );

    const first = await plans.addFairStudentToDuty(staff2, draftId, kitchen, "last10");
    expect(first).toEqual({ studentId: benId, dutyTypeId: kitchen });
    const second = await plans.addFairStudentToDuty(staff1, draftId, kitchen, "last10");
    expect(second).toEqual({ studentId: adaId, dutyTypeId: kitchen });
    // Nobody left without a Duty.
    expect(await plans.addFairStudentToDuty(staff1, draftId, kitchen, "last10")).toBeNull();

    // Undo of the first press removes only Ben's Kitchen; Ada's later pick and a Tea given to Ben since stay.
    await plans.setDraftStudentDuties(staff1, draftId, benId, [kitchen, tea]);
    await plans.undoFairAssign(staff1, draftId, [first!]);
    const after = await plans.draftPlan(staff1);
    const mine = after?.assignments.filter((a) => a.studentId === adaId || a.studentId === benId);
    expect(mine?.toSorted((a, b) => a.studentId - b.studentId)).toEqual(
      [
        { dutyTypeId: kitchen, studentId: adaId },
        { dutyTypeId: tea, studentId: benId },
      ].toSorted((a, b) => a.studentId - b.studentId),
    );
  });

  test("two + presses on different Duty types at once never both give the same Student a Duty", async () => {
    const kitchen = await newDutyType("Kitchen race");
    const hall = await newDutyType("Hallway race");
    const tea = await newDutyType("Tea race");

    // Ben is the only active Student without a Duty, so both presses pick him.
    const draftId = await plans.createDutyPlanDraft(staff1);
    madePlans.push(draftId);
    const { students } = await plans.publishedRounds(staff1);
    const others = students.filter((s) => s.isActive && s.id !== benId);
    await Promise.all(others.map((s) => plans.setDraftStudentDuties(staff1, draftId, s.id, [tea])));

    const outcomes = await Promise.all(
      [kitchen, hall].map((dutyTypeId, i) =>
        plans
          .addFairStudentToDuty(i === 0 ? staff1 : staff2, draftId, dutyTypeId, "last10")
          .then((added) => (added ? "added" : "none"), (e: unknown) => (e instanceof UserError ? e.key : e)),
      ),
    );

    expect(outcomes.filter((o) => o === "added")).toHaveLength(1);
    expect(outcomes.filter((o) => o !== "added")).toEqual([
      expect.stringMatching(/^(none|duties\.errors\.alreadyAssigned)$/),
    ]);
    const draft = await plans.draftPlan(staff1);
    expect(draft?.assignments.filter((a) => a.studentId === benId)).toHaveLength(1);
  });
});
