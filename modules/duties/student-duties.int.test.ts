// Student-account Duties DAL integration tests against local Supabase (ADR 0006; docs/CONTEXT.md,
// "Duty"). Covers both narrow `security definer` reads in `modules/duties/student-duties.ts`:
// - `myDuties`: the caller's own active Duty names for the Student Home tile
// - `dutyPlanOverview`: the whole active Duty plan for `/me/duties`, with locale-formatted and
//   locale-sorted assignees, `ownDuties` and per-Duty `isMine` flags, grouped by Duty area
//
// Cleans up its Facility's Duty plans via service_role (`fx.db`) so the single draft/active slots are
// free for each test. The tests share one Duty type catalog, so overview assertions look only at the
// Duty types their test made.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueDutyTypeCode, uniqueName, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import de from "@/locales/de/messages.json";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import { sortByDutyOrder } from "@/modules/duties/duty-order";
import * as catalog from "@/modules/duties/duty-types";
import {
  dutyPlanOverview,
  myDuties,
  type DutyPlanOverview,
} from "@/modules/duties/student-duties";
import * as plans from "@/modules/duties/plans";

const i18nEn = createI18n(localeSettings("en"), en);
const i18nTr = createI18n(localeSettings("tr"), tr);
const i18nDe = createI18n(localeSettings("de"), de);

const fx = setupFixtures();
const madeDutyTypes: number[] = [];
const madeAreas: number[] = [];
const madePlans: number[] = [];

let admin: UserClient;
let staff: UserClient;
let adaClient: UserClient;
let danaClient: UserClient;
let eveClient: UserClient;
let pendingClient: UserClient;

let ada: { id: number; first_name: string; last_name: string };
let adaId: number;
let ben: { id: number; first_name: string; last_name: string };
let dana: { id: number; first_name: string; last_name: string };
let eveId: number;

async function cleanupDutyPlans() {
  if (madePlans.length > 0) {
    await fx.db.from("duty_plans").delete().in("id", madePlans);
    madePlans.length = 0;
  }
  await fx.db.from("duty_plans").delete().eq("facility_id", await fx.ownFacilityId()).in("status", ["draft", "active"]);
}

beforeAll(async () => {
  const [adminUser, staffUser, pendingUser, adaRow, benRow, danaRow, eve] = await Promise.all([
    fx.facilityAdmin(),
    fx.staff(),
    fx.pendingUser(),
    fx.student({ firstName: "Ada", lastName: "Lovelace" }),
    fx.student({ firstName: "Ben", lastName: "Parker" }),
    fx.student({ firstName: "Dana", lastName: "Scully" }),
    fx.student({ firstName: "Eve", lastName: "Adams" }),
  ]);
  ada = adaRow;
  adaId = ada.id;
  ben = benRow;
  dana = danaRow;
  eveId = eve.id;

  const [adaAccount, danaAccount, eveAccount] = await Promise.all([
    fx.studentAccount(adaId),
    fx.studentAccount(dana.id),
    fx.studentAccount(eveId),
  ]);

  [admin, staff, pendingClient, adaClient, danaClient, eveClient] = await Promise.all([
    signIn(adminUser),
    signIn(staffUser),
    signIn(pendingUser),
    signIn(adaAccount),
    signIn(danaAccount),
    signIn(eveAccount),
  ]);
});

beforeEach(async () => {
  await cleanupDutyPlans();
  await fx.db.from("students").update({ is_active: true }).in("id", [adaId, ben.id, dana.id, eveId]);
});

afterAll(async () => {
  await cleanupDutyPlans();
  if (madeDutyTypes.length > 0) {
    await fx.db.from("duty_types").delete().in("id", madeDutyTypes);
  }
  if (madeAreas.length > 0) {
    await fx.db.from("duty_areas").delete().in("id", madeAreas);
  }
});


async function newDutyType(name: string, description?: string | null, areaId?: number) {
  const id = await catalog.addDutyType(admin, {
    name: uniqueName(name),
    code: uniqueDutyTypeCode(),
    description: description ?? null,
    areaId,
  });
  madeDutyTypes.push(id);
  return id;
}

/** The overview's Duties, flattened, limited to the given Duty types. */
function dutiesOf(overview: DutyPlanOverview | null, ids: readonly number[]) {
  return (overview?.areas ?? []).flatMap((a) => a.duties).filter((d) => ids.includes(d.dutyTypeId));
}

describe("myDuties server-only DAL", () => {
  test("returns empty when no active plan exists or only a draft exists", async () => {
    const kitchen = await newDutyType("Kitchen", "Wipe counters\nSweep floor");

    expect(await myDuties(adaClient)).toEqual([]);

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Draft Only" });
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff, draftId, adaId, [kitchen]);

    // Draft assignments stay completely invisible to Student accounts.
    expect(await myDuties(adaClient)).toEqual([]);
  });

  test("returns only the caller's active Duty ids and names, ignoring inactive accounts and archived plans", async () => {
    const kitchenName = uniqueName("Kitchen");
    const teaName = uniqueName("Tea");
    const hallwayName = uniqueName("Hallway");

    const kitchen = await catalog.addDutyType(admin, {
      name: kitchenName,
      code: uniqueDutyTypeCode(),
      description: "Wipe counters\nTake out bins",
    });
    const tea = await catalog.addDutyType(admin, { name: teaName, code: uniqueDutyTypeCode(), description: null });
    const hallway = await catalog.addDutyType(admin, {
      name: hallwayName,
      code: uniqueDutyTypeCode(),
      description: "Sweep stairs",
    });
    madeDutyTypes.push(kitchen, tea, hallway);

    const plan1Id = await plans.createDutyPlanDraft(staff, { title: "Autumn Plan" });
    madePlans.push(plan1Id);
    await plans.setDraftStudentDuties(staff, plan1Id, adaId, [tea, kitchen]);
    await plans.setDraftStudentDuties(staff, plan1Id, dana.id, [kitchen]);
    await plans.setDraftStudentDuties(staff, plan1Id, eveId, [hallway]);
    await plans.publishDutyPlanDraft(staff);

    // Home tile reads strictly dutyTypeId, dutyName and kind (no partners or plan metadata).
    const adaDuties = await myDuties(adaClient);
    expect(adaDuties).toEqual([
      { dutyTypeId: kitchen, dutyName: kitchenName, kind: "duty" },
      { dutyTypeId: tea, dutyName: teaName, kind: "duty" },
    ]);
    for (const d of adaDuties) {
      expect(Object.keys(d).sort()).toEqual(["dutyName", "dutyTypeId", "kind"]);
    }

    expect(await myDuties(eveClient)).toEqual([{ dutyTypeId: hallway, dutyName: hallwayName, kind: "duty" }]);

    // Deactivating Dana empties Dana's own myDuties().
    await fx.db.from("students").update({ is_active: false }).eq("id", dana.id);
    expect(await myDuties(danaClient)).toEqual([]);

    // Publishing Plan 2 archives Plan 1: Ada sees only Plan 2, Eve sees empty.
    const plan2Id = await plans.createDutyPlanDraft(staff, { title: "Winter Plan" });
    madePlans.push(plan2Id);
    await plans.setDraftStudentDuties(staff, plan2Id, adaId, [hallway]);
    await plans.publishDutyPlanDraft(staff);

    expect(await myDuties(adaClient)).toEqual([{ dutyTypeId: hallway, dutyName: hallwayName, kind: "duty" }]);
    expect(await myDuties(eveClient)).toEqual([]);
  });

  test("returns Duties across Duty areas in the same order as the canonical Duty order comparator", async () => {
    // Guards the SQL ORDER BY against drift from compareDutyOrder.
    const late = await catalog.addDutyArea(admin, { name: uniqueName("Late area") });
    const early = await catalog.addDutyArea(admin, { name: uniqueName("Early area") });
    madeAreas.push(late, early);
    // Move Early above Late so area order and creation order disagree.
    expect(await catalog.moveDutyArea(admin, early, true)).toBe(true);

    // Position within the area (then name) alone would interleave them: late1, early1, late2.
    const late1 = await newDutyType("Alpha one", null, late);
    const late2 = await newDutyType("Alpha two", null, late);
    const early1 = await newDutyType("Zulu one", null, early);
    // Two more that tie on position, so the database collation decides: "apple" before "Banana".
    const banana = await newDutyType("Banana", null, early);
    const apple = await newDutyType("apple", null, early);
    await fx.db.from("duty_types").update({ position: 99 }).in("id", [banana, apple]);

    const planId = await plans.createDutyPlanDraft(staff, { title: "Ordered Plan" });
    madePlans.push(planId);
    await plans.setDraftStudentDuties(staff, planId, adaId, [late2, banana, early1, apple, late1]);
    await plans.publishDutyPlanDraft(staff);

    const fromDatabase = (await myDuties(adaClient)).map((d) => d.dutyTypeId);
    const catalogEntries = (await catalog.dutyTypes(staff)).filter((d) =>
      [late1, late2, early1, banana, apple].includes(d.id),
    );

    expect(fromDatabase).toEqual([early1, apple, banana, late1, late2]);
    expect(sortByDutyOrder(catalogEntries).map((d) => d.id)).toEqual(fromDatabase);
  });

  test("returns empty for staff, admin, and pending callers without widening table RLS", async () => {
    const kitchen = await newDutyType("Kitchen");
    const planId = await plans.createDutyPlanDraft(staff, { title: "Active Plan" });
    madePlans.push(planId);
    await plans.setDraftStudentDuties(staff, planId, adaId, [kitchen]);
    await plans.setDraftStudentDuties(staff, planId, ben.id, [kitchen]);
    await plans.publishDutyPlanDraft(staff);

    expect(await myDuties(staff)).toEqual([]);
    expect(await myDuties(admin)).toEqual([]);
    expect(await myDuties(pendingClient)).toEqual([]);

    // Direct reads by Ada still see only Ada's own student row and zero duty table rows.
    const { data: studentsRows } = await adaClient.from("students").select("id");
    expect(studentsRows).toEqual([{ id: adaId }]);

    const [{ data: planRows }, { data: assignmentRows }, { data: typeRows }] = await Promise.all([
      adaClient.from("duty_plans").select("id"),
      adaClient.from("duty_assignments").select("id"),
      adaClient.from("duty_types").select("id"),
    ]);
    expect(planRows).toEqual([]);
    expect(assignmentRows).toEqual([]);
    expect(typeRows).toEqual([]);
  });
});

describe("dutyPlanOverview server-only DAL", () => {
  test("returns null when no plan is active, and ignores drafts", async () => {
    const kitchen = await newDutyType("Kitchen");
    expect(await dutyPlanOverview(adaClient, i18nEn)).toBeNull();

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Draft Only" });
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff, draftId, adaId, [kitchen]);
    expect(await dutyPlanOverview(adaClient, i18nEn)).toBeNull();
  });

  test("returns formatted assignees, ownDuties, and per-Duty isMine flags while hiding inactive Students and retired Duties", async () => {
    const kitchen = await newDutyType("Kitchen", "Wipe counters\nTake out bins");
    const tea = await newDutyType("Tea");
    const hallway = await newDutyType("Hallway", "Sweep stairs");
    const ids = [kitchen, tea, hallway];

    const planId = await plans.createDutyPlanDraft(staff, { title: "Autumn Plan" });
    madePlans.push(planId);
    await plans.setDraftStudentDuties(staff, planId, adaId, [kitchen]);
    await plans.setDraftStudentDuties(staff, planId, ben.id, [kitchen]);
    await plans.setDraftStudentDuties(staff, planId, dana.id, [hallway]);
    await plans.publishDutyPlanDraft(staff);

    const forAda = await dutyPlanOverview(adaClient, i18nEn);
    expect(forAda?.planTitle).toBe("Autumn Plan");
    // Ada's own line names only her Duty and its partner, from the same rows.
    expect(forAda?.ownDuties).toEqual([
      { dutyTypeId: kitchen, dutyName: dutiesOf(forAda, [kitchen])[0].dutyName, partners: [`${ben.first_name} ${ben.last_name}`] },
    ]);
    expect(forAda?.publishedAt).toBeTruthy();

    const byId = new Map(dutiesOf(forAda, ids).map((d) => [d.dutyTypeId, d]));
    expect(byId.get(kitchen)).toMatchObject({
      dutyDescription: "Wipe counters\nTake out bins",
      isMine: true,
      assignees: [
        { name: `${ada.first_name} ${ada.last_name}`, isMe: true },
        { name: `${ben.first_name} ${ben.last_name}`, isMe: false },
      ],
    });
    // Nobody is on Tea: it is still listed, with no names and isMine false.
    expect(byId.get(tea)).toMatchObject({ dutyDescription: null, isMine: false, assignees: [] });
    expect(byId.get(hallway)).toMatchObject({
      isMine: false,
      assignees: [{ name: `${dana.first_name} ${dana.last_name}`, isMe: false }],
    });

    // Assignees carry formatted name and the caller flag only: no ids, codes or profile data.
    for (const a of byId.get(kitchen)!.assignees) {
      expect(Object.keys(a).sort()).toEqual(["isMe", "name"]);
    }

    // Eve has no Duty but sees the same plan, with no own Duties and every isMine false.
    const forEve = await dutyPlanOverview(eveClient, i18nEn);
    expect(forEve?.ownDuties).toEqual([]);
    expect(dutiesOf(forEve, ids).every((d) => !d.isMine)).toBe(true);
    expect(dutiesOf(forEve, ids).map((d) => d.assignees.length)).toEqual(
      dutiesOf(forAda, ids).map((d) => d.assignees.length),
    );

    // A deactivated Student disappears from the list and loses the page.
    await fx.db.from("students").update({ is_active: false }).eq("id", dana.id);
    expect(dutiesOf(await dutyPlanOverview(adaClient, i18nEn), [hallway])[0].assignees).toEqual([]);
    expect(await dutyPlanOverview(danaClient, i18nEn)).toBeNull();

    // A retired Duty type leaves the list.
    await catalog.retireDutyType(admin, tea, true);
    expect(dutiesOf(await dutyPlanOverview(adaClient, i18nEn), [tea])).toEqual([]);

    // Publishing Plan 2 archives Plan 1: Plan 1's assignments never leak.
    const plan2Id = await plans.createDutyPlanDraft(staff, { title: "Winter Plan" });
    madePlans.push(plan2Id);
    await plans.setDraftStudentDuties(staff, plan2Id, eveId, [hallway]);
    await plans.publishDutyPlanDraft(staff);

    const afterPlan2 = await dutyPlanOverview(adaClient, i18nEn);
    expect(afterPlan2).toMatchObject({ planTitle: "Winter Plan", ownDuties: [], ownReps: [] });
    expect(dutiesOf(afterPlan2, [kitchen])[0]).toMatchObject({ assignees: [], isMine: false });
  });

  test("formats full names and sorts assignees using the caller's locale collation", async () => {
    const [sule, can, cinar, sema] = await Promise.all([
      fx.student({ firstName: "Şule", lastName: "Şahin" }),
      fx.student({ firstName: "Can", lastName: "Ceylan" }),
      fx.student({ firstName: "Çınar", lastName: "Çelik" }),
      fx.student({ firstName: "Sema", lastName: "Sarı" }),
    ]);
    const canAccount = await fx.studentAccount(can.id);
    const canClient = await signIn(canAccount);

    const kitchen = await newDutyType("Locale Kitchen");
    const planId = await plans.createDutyPlanDraft(staff, { title: "Locale Plan" });
    madePlans.push(planId);
    await Promise.all(
      [sule, can, cinar, sema].map((s) => plans.setDraftStudentDuties(staff, planId, s.id, [kitchen])),
    );
    await plans.publishDutyPlanDraft(staff);

    // Turkish collation on common.fullName ("{first} {last}"): C < Ç and S < Ş.
    const fullName = (s: { first_name: string; last_name: string }) => `${s.first_name} ${s.last_name}`;
    const inTr = await dutyPlanOverview(canClient, i18nTr);
    const trKitchen = dutiesOf(inTr, [kitchen])[0];
    expect(trKitchen.isMine).toBe(true);
    expect(trKitchen.assignees).toEqual([
      { name: fullName(can), isMe: true },
      { name: fullName(cinar), isMe: false },
      { name: fullName(sema), isMe: false },
      { name: fullName(sule), isMe: false },
    ]);

    // English and German also sort by common.fullName ("{first} {last}").
    const inEn = await dutyPlanOverview(canClient, i18nEn);
    const inDe = await dutyPlanOverview(canClient, i18nDe);
    expect(dutiesOf(inEn, [kitchen])[0].assignees[0]).toEqual({ name: fullName(can), isMe: true });
    expect(dutiesOf(inDe, [kitchen])[0].assignees[0]).toEqual({ name: fullName(can), isMe: true });
  });

  test("lists Duties under Duty areas in canonical Duty order", async () => {
    const late = await catalog.addDutyArea(admin, { name: uniqueName("Late area") });
    const early = await catalog.addDutyArea(admin, { name: uniqueName("Early area") });
    madeAreas.push(late, early);
    expect(await catalog.moveDutyArea(admin, early, true)).toBe(true);

    const late1 = await newDutyType("Alpha one", null, late);
    const late2 = await newDutyType("Alpha two", null, late);
    const early1 = await newDutyType("Zulu one", null, early);
    const ids = [late1, late2, early1];

    const planId = await plans.createDutyPlanDraft(staff, { title: "Ordered Plan" });
    madePlans.push(planId);
    await plans.setDraftStudentDuties(staff, planId, adaId, [late2]);
    await plans.publishDutyPlanDraft(staff);

    const overview = await dutyPlanOverview(adaClient, i18nEn);
    const fromDatabase = dutiesOf(overview, ids).map((d) => d.dutyTypeId);
    const catalogEntries = (await catalog.dutyTypes(staff)).filter((d) => ids.includes(d.id));
    expect(fromDatabase).toEqual([early1, late1, late2]);
    expect(sortByDutyOrder(catalogEntries).map((d) => d.id)).toEqual(fromDatabase);

    // Each area appears once, holding its own Duties.
    const areaIds = overview!.areas.map((a) => a.areaId);
    expect(new Set(areaIds).size).toBe(areaIds.length);
    expect(overview!.areas.find((a) => a.areaId === late)!.duties.map((d) => d.dutyTypeId)).toEqual([late1, late2]);
  });

  test("lists Reps last as their own group with no Duty area, and names the caller's Rep apart from its Duties", async () => {
    const kitchen = await newDutyType("Kitchen");
    const repId = await catalog.addDutyType(admin, { name: uniqueName("Class rep"), code: uniqueDutyTypeCode(), kind: "rep" });
    madeDutyTypes.push(repId);

    const planId = await plans.createDutyPlanDraft(staff, { title: "Rep Plan" });
    madePlans.push(planId);
    await plans.setDraftStudentDuties(staff, planId, adaId, [repId, kitchen]);
    await plans.setDraftStudentDuties(staff, planId, ben.id, [repId]);
    await plans.publishDutyPlanDraft(staff);

    const overview = await dutyPlanOverview(adaClient, i18nEn);
    const last = overview!.areas.at(-1)!;
    expect(last).toMatchObject({ areaId: null, areaName: null });
    expect(last.duties.map((d) => d.dutyTypeId)).toContain(repId);
    expect(overview!.areas.filter((a) => a.areaId === null)).toHaveLength(1);

    const repName = dutiesOf(overview, [repId])[0].dutyName;
    expect(overview!.ownReps).toEqual([
      { dutyTypeId: repId, dutyName: repName, partners: [`${ben.first_name} ${ben.last_name}`] },
    ]);
    expect(overview!.ownDuties.map((d) => d.dutyTypeId)).toEqual([kitchen]);

    expect(await myDuties(adaClient)).toEqual([
      { dutyTypeId: kitchen, dutyName: dutiesOf(overview, [kitchen])[0].dutyName, kind: "duty" },
      { dutyTypeId: repId, dutyName: repName, kind: "rep" },
    ]);
  });

  test("returns null for staff, admin and pending callers", async () => {
    const kitchen = await newDutyType("Kitchen");
    const planId = await plans.createDutyPlanDraft(staff, { title: "Active Plan" });
    madePlans.push(planId);
    await plans.setDraftStudentDuties(staff, planId, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff);

    expect(await dutyPlanOverview(staff, i18nEn)).toBeNull();
    expect(await dutyPlanOverview(admin, i18nEn)).toBeNull();
    expect(await dutyPlanOverview(pendingClient, i18nEn)).toBeNull();
  });
});
