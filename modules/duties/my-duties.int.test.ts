// Student My duties DAL integration tests against local Supabase (Spec #134, Ticket #138).
// Cleans up test Duty plans and Duty types via service_role (`fx.db`) so singleton draft/active
// slots never collide with other integration suites.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { sortByDutyOrder } from "@/modules/duties/duty-order";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { myDuties } from "@/modules/duties/my-duties";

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

let adaId: number;
let ben: { id: number; first_name: string; last_name: string };
let cem: { id: number; first_name: string; last_name: string };
let dana: { id: number; first_name: string; last_name: string };
let eveId: number;

async function cleanupDutyPlans() {
  if (madePlans.length > 0) {
    await fx.db.from("duty_plans").delete().in("id", madePlans);
    madePlans.length = 0;
  }
  await fx.db.from("duty_plans").delete().in("status", ["draft", "active"]);
}

beforeAll(async () => {
  const [adminUser, staffUser, pendingUser, ada, benRow, cemRow, danaRow, eve] = await Promise.all([
    fx.admin(),
    fx.staff(),
    fx.pendingUser(),
    fx.student({ firstName: "Ada", lastName: "Lovelace" }),
    fx.student({ firstName: "Ben", lastName: "Parker" }),
    fx.student({ firstName: "Cem", lastName: "Yılmaz" }),
    fx.student({ firstName: "Dana", lastName: "Scully" }),
    fx.student({ firstName: "Eve", lastName: "Adams" }),
  ]);
  adaId = ada.id;
  ben = benRow;
  cem = cemRow;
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
  await fx.db.from("students").update({ is_active: true }).in("id", [adaId, ben.id, cem.id, dana.id, eveId]);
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

const uniqueCode = () => randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();

async function newDutyType(name: string, description?: string | null, areaId?: number) {
  const id = await catalog.addDutyType(admin, {
    name: uniqueName(name),
    code: uniqueCode(),
    description: description ?? null,
    areaId,
  });
  madeDutyTypes.push(id);
  return id;
}

describe("myDuties server-only DAL", () => {
  test("returns empty when no active plan exists or only a draft exists", async () => {
    const kitchen = await newDutyType("Kitchen", "Wipe counters\nSweep floor");

    expect(await myDuties(adaClient)).toEqual([]);

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Draft Only" });
    madePlans.push(draftId);
    await plans.addDraftAssignment(staff, draftId, kitchen, adaId);

    // Draft assignments stay completely invisible to Student accounts.
    expect(await myDuties(adaClient)).toEqual([]);
  });

  test("returns only caller's active Duties in display order with active co-assigned partners", async () => {
    const kitchenName = uniqueName("Kitchen");
    const teaName = uniqueName("Tea");
    const hallwayName = uniqueName("Hallway");

    const kitchen = await catalog.addDutyType(admin, {
      name: kitchenName,
      code: uniqueCode(),
      description: "Wipe counters\nTake out bins",
    });
    const tea = await catalog.addDutyType(admin, { name: teaName, code: uniqueCode(), description: null });
    const hallway = await catalog.addDutyType(admin, {
      name: hallwayName,
      code: uniqueCode(),
      description: "Sweep stairs",
    });
    madeDutyTypes.push(kitchen, tea, hallway);

    const plan1Id = await plans.createDutyPlanDraft(staff, { title: "Autumn Plan" });
    madePlans.push(plan1Id);
    await plans.addDraftAssignment(staff, plan1Id, tea, adaId);
    await plans.addDraftAssignment(staff, plan1Id, kitchen, adaId);
    await plans.addDraftAssignment(staff, plan1Id, kitchen, cem.id);
    await plans.addDraftAssignment(staff, plan1Id, kitchen, ben.id);
    await plans.addDraftAssignment(staff, plan1Id, kitchen, dana.id);
    await plans.addDraftAssignment(staff, plan1Id, hallway, eveId);
    await plans.publishDutyPlanDraft(staff);

    // Ada sees Kitchen (with Ben, Cem, Dana — never self or Eve) then Tea (solo).
    const adaDuties = await myDuties(adaClient);
    expect(adaDuties).toHaveLength(2);
    expect(adaDuties[0]).toMatchObject({
      dutyTypeId: kitchen,
      dutyName: kitchenName,
      dutyDescription: "Wipe counters\nTake out bins",
      planId: plan1Id,
      planTitle: "Autumn Plan",
      partners: [
        { firstName: ben.first_name, lastName: ben.last_name },
        { firstName: cem.first_name, lastName: cem.last_name },
        { firstName: dana.first_name, lastName: dana.last_name },
      ],
    });
    expect(adaDuties[0].publishedAt).toBeTruthy();
    expect(adaDuties[1]).toMatchObject({
      dutyTypeId: tea,
      dutyName: teaName,
      dutyDescription: null,
      planId: plan1Id,
      planTitle: "Autumn Plan",
      partners: [],
    });

    // Partner objects expose strictly firstName and lastName (no ids or profile data).
    for (const p of adaDuties[0].partners) {
      expect(Object.keys(p).sort()).toEqual(["firstName", "lastName"]);
    }

    // Eve sees only Hallway solo.
    expect(await myDuties(eveClient)).toEqual([
      expect.objectContaining({
        dutyTypeId: hallway,
        dutyName: hallwayName,
        dutyDescription: "Sweep stairs",
        partners: [],
      }),
    ]);

    // Deactivating Dana removes Dana from Ada's partners and empties Dana's own myDuties().
    await fx.db.from("students").update({ is_active: false }).eq("id", dana.id);
    const afterDeactivation = await myDuties(adaClient);
    expect(afterDeactivation[0].partners).toEqual([
      { firstName: ben.first_name, lastName: ben.last_name },
      { firstName: cem.first_name, lastName: cem.last_name },
    ]);
    expect(await myDuties(danaClient)).toEqual([]);

    // Publishing Plan 2 archives Plan 1: Ada sees only Plan 2, Eve sees empty.
    const plan2Id = await plans.createDutyPlanDraft(staff, { title: "Winter Plan" });
    madePlans.push(plan2Id);
    await plans.addDraftAssignment(staff, plan2Id, hallway, adaId);
    await plans.publishDutyPlanDraft(staff);

    expect(await myDuties(adaClient)).toEqual([
      expect.objectContaining({
        dutyTypeId: hallway,
        dutyName: hallwayName,
        planId: plan2Id,
        planTitle: "Winter Plan",
        partners: [],
      }),
    ]);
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
    for (const dutyTypeId of [late2, banana, early1, apple, late1]) {
      await plans.addDraftAssignment(staff, planId, dutyTypeId, adaId);
    }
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
    await plans.addDraftAssignment(staff, planId, kitchen, adaId);
    await plans.addDraftAssignment(staff, planId, kitchen, ben.id);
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
