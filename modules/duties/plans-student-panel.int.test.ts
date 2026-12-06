// Duties' Student panel read (`plans.forStudentPanel`) against local Supabase (Spec #204, Ticket
// #213): what a staff member sees of one Student's Duties on the active Duty plan. Cleans up test Duty plans, Duty types and
// Duty areas via service_role (`fx.db`) so the singleton draft/active slots never collide with
// other integration suites.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";

const fx = setupFixtures();
const madeDutyTypes: number[] = [];
const madeAreas: number[] = [];
const madePlans: number[] = [];

let admin: UserClient;
let staff: UserClient;
let adaId: number;
let benId: number;

async function cleanupDutyPlans() {
  // Archived Duty plans too: their assignments would keep the Duty types from being deleted.
  if (madePlans.length > 0) {
    await fx.db.from("duty_plans").delete().in("id", madePlans);
    madePlans.length = 0;
  }
  await fx.db.from("duty_plans").delete().in("status", ["draft", "active"]);
}

beforeAll(async () => {
  const [adminUser, staffUser, ada, ben] = await Promise.all([
    fx.admin(),
    fx.staff(),
    fx.student({ firstName: "Ada", lastName: "Lovelace" }),
    fx.student({ firstName: "Ben", lastName: "Parker" }),
  ]);
  adaId = ada.id;
  benId = ben.id;
  [admin, staff] = await Promise.all([signIn(adminUser), signIn(staffUser)]);
});

beforeEach(cleanupDutyPlans);

afterAll(async () => {
  await cleanupDutyPlans();
  if (madeDutyTypes.length > 0) await fx.db.from("duty_types").delete().in("id", madeDutyTypes);
  if (madeAreas.length > 0) await fx.db.from("duty_areas").delete().in("id", madeAreas);
});

const uniqueCode = () => randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();

async function newDutyType(name: string, areaId?: number) {
  const id = await catalog.addDutyType(admin, { name: uniqueName(name), code: uniqueCode(), areaId });
  madeDutyTypes.push(id);
  return id;
}

/** Publishes a Duty plan giving each Student the listed Duty types. */
async function publish(title: string, duties: [studentId: number, dutyTypeIds: number[]][]) {
  const planId = await plans.createDutyPlanDraft(staff, { title });
  madePlans.push(planId);
  for (const [studentId, ids] of duties) await plans.setDraftStudentDuties(staff, planId, studentId, ids);
  await plans.publishDutyPlanDraft(staff);
  return planId;
}

describe("plans.forStudentPanel", () => {
  test("lists the Student's Duties on the active Duty plan, by Duty type under its Duty area", async () => {
    const late = await catalog.addDutyArea(admin, { name: uniqueName("Late area") });
    const early = await catalog.addDutyArea(admin, { name: uniqueName("Early area") });
    madeAreas.push(late, early);
    // Early goes above Late, so Duty area order and creation order disagree.
    expect(await catalog.moveDutyArea(admin, early, true)).toBe(true);
    const late1 = await newDutyType("Alpha one", late);
    const late2 = await newDutyType("Alpha two", late);
    const early1 = await newDutyType("Zulu one", early);
    const bens = await newDutyType("Somebody else's", early);

    const planId = await publish("Autumn plan", [
      [adaId, [late2, early1, late1]],
      [benId, [bens]],
    ]);

    const result = await plans.forStudentPanel(staff, adaId);

    expect(result?.plan).toMatchObject({ id: planId, title: "Autumn plan" });
    expect(result?.plan.publishedAt).toBeTruthy();
    expect(result?.duties.map((d) => d.id)).toEqual([early1, late1, late2]);
    expect(result?.duties.map((d) => d.areaId)).toEqual([early, late, late]);
  });

  test("a Student with no Duties on the active Duty plan has an empty list", async () => {
    const kitchen = await newDutyType("Kitchen");
    const planId = await publish("Ben only", [[benId, [kitchen]]]);

    const result = await plans.forStudentPanel(staff, adaId);

    expect(result?.plan.id).toBe(planId);
    expect(result?.duties).toEqual([]);
  });

  test("is null without an active Duty plan, even when a draft gives the Student Duties", async () => {
    expect(await plans.forStudentPanel(staff, adaId)).toBeNull();

    const kitchen = await newDutyType("Kitchen");
    const draftId = await plans.createDutyPlanDraft(staff, { title: "Draft only" });
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff, draftId, adaId, [kitchen]);

    expect(await plans.forStudentPanel(staff, adaId)).toBeNull();
  });

  test("leaves out the Duties of an archived Duty plan", async () => {
    const kitchen = await newDutyType("Kitchen");
    const tea = await newDutyType("Tea");
    await publish("Round one", [[adaId, [kitchen]]]);
    await publish("Round two", [[adaId, [tea]]]);

    expect((await plans.forStudentPanel(staff, adaId))?.duties.map((d) => d.id)).toEqual([tea]);
  });

  test("a retired Duty type is no longer one of the Student's Duties", async () => {
    const kitchen = await newDutyType("Kitchen");
    const seasonal = await newDutyType("Seasonal garden");
    await publish("With a seasonal Duty", [[adaId, [kitchen, seasonal]]]);

    await catalog.retireDutyType(admin, seasonal, true);

    expect((await plans.forStudentPanel(staff, adaId))?.duties.map((d) => d.id)).toEqual([kitchen]);
  });

  test("shows a Student account and a Roll call taker no other Student's Duties", async () => {
    const kitchen = await newDutyType("Kitchen");
    await publish("Ben only", [[benId, [kitchen]]]);
    const [own, taking] = await Promise.all([fx.student(), fx.student()]);
    const account = await signIn(await fx.studentAccount(own.id));
    const taker = await signIn(await fx.rollCallTaker(taking.id));
    expect((await plans.forStudentPanel(staff, benId))?.duties.map((d) => d.id)).toEqual([kitchen]);

    expect((await plans.forStudentPanel(account, benId))?.duties ?? []).toEqual([]);
    expect((await plans.forStudentPanel(taker, benId))?.duties ?? []).toEqual([]);
  });
});
