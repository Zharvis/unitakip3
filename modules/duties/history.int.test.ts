// Duties Core History integration tests against the local Supabase stack (Spec #134, Ticket #139):
// verifies zero audit rows for unpublished drafts, exact audit rows on publish and active-plan
// Duty type retirement, Student History JSON filtering, and preserved Duty type name snapshots
// even after a Duty type is retired and renamed — all read through lib/history-server.ts.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { readHistory } from "@/lib/history-server";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { history } from "@/modules/registry";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const madeDutyTypes: number[] = [];
const madePlans: number[] = [];

let admin: UserClient;
let staff1: UserClient;
let staff2: UserClient;
let adminId: string;
let staff1Id: string;
let staff2Id: string;
let adaId: number;
let adaPublicId: string;
let adaName: string;
let benId: number;
let cyId: number;

async function cleanupDutyPlans() {
  if (madePlans.length > 0) {
    await fx.db.from("duty_plans").delete().in("id", madePlans);
    madePlans.length = 0;
  }
  await fx.db.from("duty_plans").delete().in("status", ["draft", "active"]);
}

beforeAll(async () => {
  const [adminUser, s1, s2, ada, ben, cy] = await Promise.all([
    fx.admin(),
    fx.staff(),
    fx.staff(),
    fx.student({ firstName: "Ada", lastName: "History" }),
    fx.student({ firstName: "Ben", lastName: "History" }),
    fx.student({ firstName: "Cy", lastName: "History" }),
  ]);
  adminId = adminUser.id;
  staff1Id = s1.id;
  staff2Id = s2.id;
  adaId = ada.id;
  adaPublicId = ada.public_id;
  adaName = `${ada.first_name} ${ada.last_name}`;
  benId = ben.id;
  cyId = cy.id;

  [admin, staff1, staff2] = await Promise.all([signIn(adminUser), signIn(s1), signIn(s2)]);
});

beforeEach(async () => {
  await cleanupDutyPlans();
});

afterAll(async () => {
  await cleanupDutyPlans();
  if (madeDutyTypes.length > 0) {
    await fx.db.from("duty_types").delete().in("id", madeDutyTypes);
  }
});

const uniqueCode = () => randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();

async function newDutyType(label: string) {
  const name = uniqueName(label);
  const code = uniqueCode();
  const id = await catalog.addDutyType(admin, { name, code });
  madeDutyTypes.push(id);
  return { id, name, code };
}

describe("Duties in History", () => {
  test("draft edits and discards stay out of History; publish and active-plan retirements appear under Duties and Student History with preserved names", async () => {
    const kitchen = await newDutyType("KitchenHist");
    const tea = await newDutyType("TeaHist");
    const hallway = await newDutyType("HallwayHist");

    // 1. Draft create, title edit, assignment edits, and discard produce ZERO audit rows.
    const abandoned = await plans.createDutyPlanDraft(staff1, { title: "Abandoned Draft" });
    madePlans.push(abandoned);
    await plans.updateDraftTitle(staff1, abandoned, "Edited Draft");
    await plans.setDraftStudentDuties(staff1, abandoned, adaId, [kitchen.id]);
    await plans.setDraftStudentDuties(staff1, abandoned, adaId, []);
    await plans.discardDutyPlanDraft(staff1, abandoned);

    const [draftPlansPage, draftAdaPage] = await Promise.all([
      readHistory(staff1, history, i18n, { module: "duties", kind: "dutyPlans" }),
      readHistory(staff1, history, i18n, { module: "duties", studentId: adaId }),
    ]);
    expect(draftPlansPage.items.filter((item) => item.rowId === abandoned)).toEqual([]);
    expect(draftAdaPage.items).toEqual([]);

    // 2. First publish: Ada -> Kitchen & Tea, Ben -> Tea, Cy -> none.
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "December 2026" });
    madePlans.push(plan1);
    await plans.setDraftStudentDuties(staff1, plan1, adaId, [kitchen.id, tea.id]);
    await plans.setDraftStudentDuties(staff1, plan1, benId, [tea.id]);
    await plans.publishDutyPlanDraft(staff1);

    // 3. Second publish as staff2: Ada -> Kitchen only (updated), Ben -> cleared (deleted), Cy -> unchanged (none).
    const plan2 = await plans.createDutyPlanDraft(staff2, { copyFromPlanId: plan1, title: "January 2027" });
    madePlans.push(plan2);
    await plans.setDraftStudentDuties(staff2, plan2, adaId, [kitchen.id]);
    await plans.setDraftStudentDuties(staff2, plan2, benId, []);
    await plans.publishDutyPlanDraft(staff2);

    // 4. Open Draft 3 with Ben -> Hallway (draft-only), then retire Hallway (should write ZERO duty_assignments rows).
    const draft3 = await plans.createDutyPlanDraft(staff2, { copyFromPlanId: plan2, title: "Draft 3" });
    madePlans.push(draft3);
    await plans.setDraftStudentDuties(staff2, draft3, benId, [hallway.id]);
    await catalog.retireDutyType(admin, hallway.id, true);

    // 5. Retire Kitchen (active on Plan 2 for Ada AND on Draft 3 for Ada -> exactly ONE duty_assignments removal for Ada).
    await catalog.retireDutyType(admin, kitchen.id, true);

    // Restore and rename/recode Kitchen afterwards to verify History still reads the preserved snapshot name.
    await catalog.retireDutyType(admin, kitchen.id, false);
    await catalog.updateDutyType(admin, kitchen.id, { name: uniqueName("KitchenRenamed"), code: uniqueCode() });

    // Read Student History for Ada under Duties through the real readHistory seam.
    const adaPage = await readHistory(staff1, history, i18n, { module: "duties", studentId: adaId });
    expect(adaPage.target).toEqual({ type: "student", id: adaId, name: adaName });

    const adaItems = [...adaPage.items].reverse();
    expect(adaItems).toHaveLength(3);
    expect(adaItems.map((item) => [item.table, item.action, item.actorId])).toEqual([
      ["duty_assignments", "insert", staff1Id],
      ["duty_assignments", "update", staff2Id],
      ["duty_assignments", "delete", adminId],
    ]);

    const adaSubject = { type: "student", student: { id: adaId, publicId: adaPublicId, name: adaName, live: true } };

    // Entry 0 (first publish): insert Kitchen & Tea with original Kitchen name preserved.
    expect(adaItems[0].subject).toEqual(adaSubject);
    expect(adaItems[0].summary).toBe(`${adaName} · ${kitchen.name}, ${tea.name} · December 2026`);

    // Entry 1 (second publish): update diff lists only duty_names with preserved original names.
    expect(adaItems[1].changes).toEqual([
      {
        field: "duty_names",
        label: "Duties",
        before: `${kitchen.name}, ${tea.name}`,
        after: kitchen.name,
      },
    ]);

    // Entry 2 (active-plan retirement): delete entry preserves original Kitchen name even after rename.
    expect(adaItems[2].subject).toEqual(adaSubject);
    expect(adaItems[2].summary).toBe(`${adaName} · ${kitchen.name} · January 2027 · duty type retired`);

    // Student History filter for Ben returns insert (Plan 1) and delete (cleared on Plan 2), not Hallway draft retire.
    const benPage = await readHistory(staff1, history, i18n, { module: "duties", studentId: benId });
    expect([...benPage.items].reverse().map((item) => item.action)).toEqual(["insert", "delete"]);

    // Unchanged Cy has ZERO duty_assignments rows.
    const cyPage = await readHistory(staff1, history, i18n, { module: "duties", studentId: cyId });
    expect(cyPage.items).toEqual([]);

    // Both published plans appear under Duties -> Duty plans.
    const plansPage = await readHistory(staff1, history, i18n, { module: "duties", kind: "dutyPlans" });
    const planItems = plansPage.items
      .filter((item) => item.table === "duty_plans" && (item.rowId === plan1 || item.rowId === plan2))
      .reverse();
    expect(planItems).toHaveLength(2);
    expect(planItems[0]).toMatchObject({ rowId: plan1, action: "insert", actorId: staff1Id });
    expect(planItems[1]).toMatchObject({ rowId: plan2, action: "insert", actorId: staff2Id });
    expect(planItems[0].summary).toContain("December 2026");
    expect(planItems[0].summary).toContain("2 duties covered");
    expect(planItems[0].summary).toContain("2 students");
  });

  test("recording a past round writes one Duty plans entry and one entry per assigned Student, labelled as a recorded past round", async () => {
    const kitchen = await newDutyType("KitchenPast");
    const tea = await newDutyType("TeaPast");

    const { id: pastId } = await plans.recordPastRound(staff1, {
      title: "Spring term 2026",
      publishedAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
      assignments: [
        { studentId: adaId, dutyTypeId: kitchen.id },
        { studentId: adaId, dutyTypeId: tea.id },
        { studentId: benId, dutyTypeId: tea.id },
      ],
    });
    madePlans.push(pastId);

    const plansPage = await readHistory(staff1, history, i18n, { module: "duties", kind: "dutyPlans" });
    const planItems = plansPage.items.filter((item) => item.table === "duty_plans" && item.rowId === pastId);
    expect(planItems).toHaveLength(1);
    expect(planItems[0]).toMatchObject({ action: "insert", actorId: staff1Id, actionLabel: "recorded past round" });
    expect(planItems[0].summary).toContain("Spring term 2026");
    expect(planItems[0].summary).toContain("2 students");

    // Earlier tests in this file leave their own entries in these Students' History.
    const [adaItems, benItems, cyItems] = await Promise.all(
      [adaId, benId, cyId].map(async (studentId) => {
        const page = await readHistory(staff1, history, i18n, { module: "duties", studentId });
        return page.items.filter((item) => item.summary.includes("Spring term 2026"));
      }),
    );
    expect(adaItems.map((item) => [item.table, item.action, item.actionLabel, item.summary])).toEqual([
      ["duty_assignments", "insert", "recorded past round", `${adaName} · ${kitchen.name}, ${tea.name} · Spring term 2026`],
    ]);
    expect(benItems.map((item) => [item.table, item.actionLabel])).toEqual([
      ["duty_assignments", "recorded past round"],
    ]);
    expect(cyItems).toEqual([]);
  });

  test("editing an archived plan writes one edited Duty plans entry with the old and new title and publish time and one entry per changed Student; a save with no changes writes nothing", async () => {
    const kitchen = await newDutyType("KitchenEdit");
    const tea = await newDutyType("TeaEdit");

    const typo = await plans.createDutyPlanDraft(staff1, { title: "Autum round" });
    madePlans.push(typo);
    await plans.setDraftStudentDuties(staff1, typo, adaId, [kitchen.id]);
    await plans.setDraftStudentDuties(staff1, typo, benId, [tea.id]);
    await plans.setDraftStudentDuties(staff1, typo, cyId, [tea.id]);
    await plans.publishDutyPlanDraft(staff1);

    const current = await plans.createDutyPlanDraft(staff1, { title: "Current round" });
    madePlans.push(current);
    await plans.setDraftStudentDuties(staff1, current, cyId, [kitchen.id]);
    await plans.publishDutyPlanDraft(staff1);

    const auditIds = async () =>
      (
        await fx.db.from("audit_log").select("id").in("table_name", ["duty_plans", "duty_assignments"]).order("id")
      ).data;

    // Saving the plan exactly as loaded (title re-typed with spaces) changes and writes nothing.
    const loaded = await plans.archivedPlan(staff2, typo);
    const auditBefore = await auditIds();
    expect(
      await plans.editPublishedPlan(staff2, {
        planId: typo,
        expectedUpdatedAt: loaded!.plan.updatedAt,
        title: " Autum round ",
        publishedAt: loaded!.plan.publishedAt!,
        assignments: loaded!.assignments,
      }),
    ).toEqual({ changed: false, changedStudents: [] });
    expect(await auditIds()).toEqual(auditBefore);
    expect((await plans.archivedPlan(staff2, typo))?.plan.updatedAt).toBe(loaded!.plan.updatedAt);

    // Ada: Kitchen -> Kitchen, Tea; Ben unchanged; Cy: Tea removed. Renamed and moved back a day.
    const publishedAt = new Date(Date.parse(loaded!.plan.publishedAt!) - 86_400_000).toISOString();
    await plans.editPublishedPlan(staff2, {
      planId: typo,
      expectedUpdatedAt: loaded!.plan.updatedAt,
      title: "Autumn round",
      publishedAt,
      assignments: [
        { studentId: adaId, dutyTypeId: kitchen.id },
        { studentId: adaId, dutyTypeId: tea.id },
        { studentId: benId, dutyTypeId: tea.id },
      ],
    });

    const plansPage = await readHistory(staff1, history, i18n, { module: "duties", kind: "dutyPlans" });
    const planItems = plansPage.items.filter((item) => item.table === "duty_plans" && item.rowId === typo && item.action === "update");
    expect(planItems).toHaveLength(1);
    expect(planItems[0]).toMatchObject({ actorId: staff2Id, actionLabel: "edited" });
    expect(planItems[0].summary).toContain("Autumn round");
    expect(planItems[0].changes.map((c) => [c.field, c.before, c.after])).toEqual([
      ["title", "Autum round", "Autumn round"],
      ["published_at", i18n.f.dateTime(loaded!.plan.publishedAt!), i18n.f.dateTime(publishedAt)],
    ]);

    const latestFor = async (studentId: number) =>
      (await readHistory(staff1, history, i18n, { module: "duties", studentId })).items[0];
    const ada = await latestFor(adaId);
    expect(ada).toMatchObject({ table: "duty_assignments", action: "update", actorId: staff2Id, actionLabel: "edited" });
    expect(ada.summary).toBe(`${adaName} · ${kitchen.name}, ${tea.name} · Autumn round`);
    expect(ada.changes.map((c) => [c.field, c.before, c.after])).toEqual([
      ["duty_names", kitchen.name, `${kitchen.name}, ${tea.name}`],
    ]);
    expect(await latestFor(cyId)).toMatchObject({ table: "duty_assignments", action: "delete", actorId: staff2Id, actionLabel: "edited" });
    // Ben's Duties on the edited plan did not change: no entry about the edit.
    const benPage = await readHistory(staff1, history, i18n, { module: "duties", studentId: benId });
    expect(benPage.items.filter((item) => item.actionLabel === "edited")).toEqual([]);
  });

  test("editing the active plan writes the same edited entries as an archived edit, with its publish time unchanged; a stale save writes nothing", async () => {
    const kitchen = await newDutyType("KitchenActiveEdit");
    const tea = await newDutyType("TeaActiveEdit");

    const live = await plans.createDutyPlanDraft(staff1, { title: "Wek 12" });
    madePlans.push(live);
    await plans.setDraftStudentDuties(staff1, live, adaId, [kitchen.id]);
    await plans.setDraftStudentDuties(staff1, live, benId, [tea.id]);
    await plans.setDraftStudentDuties(staff1, live, cyId, [tea.id]);
    await plans.publishDutyPlanDraft(staff1);
    const active = await plans.activePlanMeta(staff2);

    const auditIds = async () =>
      (
        await fx.db.from("audit_log").select("id").in("table_name", ["duty_plans", "duty_assignments"]).order("id")
      ).data;

    // Ada: Kitchen -> Kitchen, Tea; Ben unchanged; Cy: Tea removed. Title typo fixed.
    const edit = {
      planId: live,
      title: "Week 12",
      assignments: [
        { studentId: adaId, dutyTypeId: kitchen.id },
        { studentId: adaId, dutyTypeId: tea.id },
        { studentId: benId, dutyTypeId: tea.id },
      ],
    };
    await plans.editPublishedPlan(staff2, { ...edit, expectedUpdatedAt: active!.updatedAt });

    const plansPage = await readHistory(staff1, history, i18n, { module: "duties", kind: "dutyPlans" });
    const planItems = plansPage.items.filter((item) => item.table === "duty_plans" && item.rowId === live && item.action === "update");
    expect(planItems).toHaveLength(1);
    expect(planItems[0]).toMatchObject({ actorId: staff2Id, actionLabel: "edited" });
    expect(planItems[0].changes.map((c) => [c.field, c.before, c.after])).toEqual([["title", "Wek 12", "Week 12"]]);

    const latestFor = async (studentId: number) =>
      (await readHistory(staff1, history, i18n, { module: "duties", studentId })).items[0];
    const ada = await latestFor(adaId);
    expect(ada).toMatchObject({ table: "duty_assignments", action: "update", actorId: staff2Id, actionLabel: "edited" });
    expect(ada.summary).toBe(`${adaName} · ${kitchen.name}, ${tea.name} · Week 12`);
    expect(await latestFor(cyId)).toMatchObject({ table: "duty_assignments", action: "delete", actorId: staff2Id, actionLabel: "edited" });
    const benPage = await readHistory(staff1, history, i18n, { module: "duties", studentId: benId });
    expect(benPage.items.filter((item) => item.actionLabel === "edited")).toEqual([]);

    // A colleague's save from the page loaded before this edit is refused and writes nothing.
    const auditBefore = await auditIds();
    await expect(
      plans.editPublishedPlan(staff1, {
        ...edit,
        title: "Week twelve",
        assignments: [],
        expectedUpdatedAt: active!.updatedAt,
      }),
    ).rejects.toMatchObject({ key: "duties.errors.planChanged" });
    expect(await auditIds()).toEqual(auditBefore);
  });

  test("deleting an archived plan writes one deleted duty_plans entry with its title, publish time and assignments, and shows in each affected Student's History", async () => {
    const kitchen = await newDutyType("KitchenDelete");
    const tea = await newDutyType("TeaDelete");

    const wrong = await plans.createDutyPlanDraft(staff1, { title: "Duplicate round" });
    madePlans.push(wrong);
    await plans.setDraftStudentDuties(staff1, wrong, adaId, [kitchen.id, tea.id]);
    await plans.setDraftStudentDuties(staff1, wrong, benId, [tea.id]);
    await plans.publishDutyPlanDraft(staff1);

    const current = await plans.createDutyPlanDraft(staff1, { title: "Current round" });
    madePlans.push(current);
    await plans.setDraftStudentDuties(staff1, current, cyId, [tea.id]);
    await plans.publishDutyPlanDraft(staff1);

    const loaded = await plans.archivedPlan(staff2, wrong);
    await plans.deleteArchivedPlan(staff2, { planId: wrong, expectedUpdatedAt: loaded!.plan.updatedAt });

    const plansPage = await readHistory(staff1, history, i18n, { module: "duties", kind: "dutyPlans" });
    const deleted = plansPage.items.filter((item) => item.table === "duty_plans" && item.rowId === wrong && item.action === "delete");
    expect(deleted).toHaveLength(1);
    expect(deleted[0]).toMatchObject({ actorId: staff2Id, actionLabel: "deleted" });
    expect(deleted[0].summary).toBe("Duplicate round · 2 students");

    const { data: auditRows } = await fx.db
      .from("audit_log")
      .select("old_data, new_data")
      .eq("table_name", "duty_plans")
      .eq("row_id", wrong)
      .eq("action", "delete");
    expect(auditRows).toEqual([
      {
        new_data: null,
        old_data: expect.objectContaining({
          id: wrong,
          title: "Duplicate round",
          published_at: loaded!.plan.publishedAt,
          reason: "duty_plan_deleted",
          // One entry per Student, ordered by student_id.
          assignments: [
            { student_id: adaId, duty_type_ids: [kitchen.id, tea.id], duty_names: [kitchen.name, tea.name] },
            { student_id: benId, duty_type_ids: [tea.id], duty_names: [tea.name] },
          ].sort((a, b) => a.student_id - b.student_id),
        }),
      },
    ]);

    const latestFor = async (studentId: number) =>
      (await readHistory(staff1, history, i18n, { module: "duties", studentId })).items[0];
    expect(await latestFor(adaId)).toMatchObject({
      table: "duty_assignments",
      action: "delete",
      actorId: staff2Id,
      summary: `${adaName} · ${kitchen.name}, ${tea.name} · Duplicate round · duty plan deleted`,
    });
    expect(await latestFor(benId)).toMatchObject({ table: "duty_assignments", action: "delete", actorId: staff2Id });
    // Cy only had Duties on the plan that stayed: nothing about the deleted round in Cy's History.
    expect((await latestFor(cyId))?.action).toBe("insert");
  });
});
