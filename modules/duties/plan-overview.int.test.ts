// Student Duties page DAL integration tests against local Supabase: every Student account sees the
// whole active Duty plan (docs/CONTEXT.md, "Duty"). Cleans up test Duty plans and Duty types via
// service_role (`fx.db`) so singleton draft/active slots never collide with other suites.
//
// The Duty type catalog is shared with other suites and the seed, so assertions look only at the
// Duty types made here.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { sortByDutyOrder } from "@/modules/duties/duty-order";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { dutyPlanOverview, hasOwnDuty, type DutyPlanOverview } from "@/modules/duties/plan-overview";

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
  await fx.db.from("duty_plans").delete().in("status", ["draft", "active"]);
}

beforeAll(async () => {
  const [adminUser, staffUser, pendingUser, adaRow, benRow, danaRow, eve] = await Promise.all([
    fx.admin(),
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

/** The overview's Duties, flattened, limited to the given Duty types. */
function dutiesOf(overview: DutyPlanOverview | null, ids: readonly number[]) {
  return (overview?.areas ?? []).flatMap((a) => a.duties).filter((d) => ids.includes(d.dutyTypeId));
}

describe("dutyPlanOverview server-only DAL", () => {
  test("returns null when no plan is active, and ignores drafts", async () => {
    const kitchen = await newDutyType("Kitchen");
    expect(await dutyPlanOverview(adaClient)).toBeNull();

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Draft Only" });
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff, draftId, adaId, [kitchen]);
    expect(await dutyPlanOverview(adaClient)).toBeNull();
  });

  test("shows every active Duty with its active Students to every Student account, the caller flagged", async () => {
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

    const forAda = await dutyPlanOverview(adaClient);
    expect(forAda).toMatchObject({ planTitle: "Autumn Plan" });
    expect(forAda?.publishedAt).toBeTruthy();
    expect(hasOwnDuty(forAda!)).toBe(true);

    const byId = new Map(dutiesOf(forAda, ids).map((d) => [d.dutyTypeId, d]));
    expect(byId.get(kitchen)).toMatchObject({
      dutyDescription: "Wipe counters\nTake out bins",
      assignees: [
        { firstName: ada.first_name, lastName: ada.last_name, isMe: true },
        { firstName: ben.first_name, lastName: ben.last_name, isMe: false },
      ],
    });
    // Nobody is on Tea: it is still listed, with no names.
    expect(byId.get(tea)).toMatchObject({ dutyDescription: null, assignees: [] });
    expect(byId.get(hallway)?.assignees).toEqual([
      { firstName: dana.first_name, lastName: dana.last_name, isMe: false },
    ]);

    // Assignees carry names and the caller flag only: no ids, codes or profile data.
    for (const a of byId.get(kitchen)!.assignees) {
      expect(Object.keys(a).sort()).toEqual(["firstName", "isMe", "lastName"]);
    }

    // Eve has no Duty but sees the same plan, with nobody flagged as her.
    const forEve = await dutyPlanOverview(eveClient);
    expect(hasOwnDuty(forEve!)).toBe(false);
    expect(dutiesOf(forEve, ids).map((d) => d.assignees.length)).toEqual(
      dutiesOf(forAda, ids).map((d) => d.assignees.length),
    );

    // A deactivated Student disappears from the list and loses the page.
    await fx.db.from("students").update({ is_active: false }).eq("id", dana.id);
    expect(dutiesOf(await dutyPlanOverview(adaClient), [hallway])[0].assignees).toEqual([]);
    expect(await dutyPlanOverview(danaClient)).toBeNull();

    // A retired Duty type leaves the list.
    await catalog.retireDutyType(admin, tea, true);
    expect(dutiesOf(await dutyPlanOverview(adaClient), [tea])).toEqual([]);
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

    const overview = await dutyPlanOverview(adaClient);
    const fromDatabase = dutiesOf(overview, ids).map((d) => d.dutyTypeId);
    const catalogEntries = (await catalog.dutyTypes(staff)).filter((d) => ids.includes(d.id));
    expect(fromDatabase).toEqual([early1, late1, late2]);
    expect(sortByDutyOrder(catalogEntries).map((d) => d.id)).toEqual(fromDatabase);

    // Each area appears once, holding its own Duties.
    const areaIds = overview!.areas.map((a) => a.areaId);
    expect(new Set(areaIds).size).toBe(areaIds.length);
    expect(overview!.areas.find((a) => a.areaId === late)!.duties.map((d) => d.dutyTypeId)).toEqual([late1, late2]);
  });

  test("returns null for staff, admin and pending callers", async () => {
    const kitchen = await newDutyType("Kitchen");
    const planId = await plans.createDutyPlanDraft(staff, { title: "Active Plan" });
    madePlans.push(planId);
    await plans.setDraftStudentDuties(staff, planId, adaId, [kitchen]);
    await plans.publishDutyPlanDraft(staff);

    expect(await dutyPlanOverview(staff)).toBeNull();
    expect(await dutyPlanOverview(admin)).toBeNull();
    expect(await dutyPlanOverview(pendingClient)).toBeNull();
  });
});
