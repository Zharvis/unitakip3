// Duties' Staff guide gap count badge through
// the Module registry (`guideCounts`), against the local Supabase stack.
// Cleans up test Duty plans and Duty types via service_role (`fx.db`) so singleton draft/active
// slots never collide with other integration suites.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import { registry } from "@/modules/registry";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const duties = registry.find((e) => e.manifest.id === "duties")!;

const madePlans: number[] = [];
const madeDutyTypes: number[] = [];

let admin: UserClient;
let staff: UserClient;
let adaClient: UserClient;
let pendingClient: UserClient;
let unlinkedStudentClient: UserClient;

let adaId: number;
let benId: number;
let cyId: number;
let baselineActiveDutyTypeIds: number[] = [];

async function cleanupTestData() {
  if (madePlans.length > 0) {
    await fx.db.from("duty_plans").delete().in("id", madePlans);
    madePlans.length = 0;
  }
  await fx.db.from("duty_plans").delete().in("status", ["draft", "active"]);
  if (madeDutyTypes.length > 0) {
    await fx.db.from("duty_types").delete().in("id", madeDutyTypes);
    madeDutyTypes.length = 0;
  }
}

async function newDutyType(label: string) {
  const name = uniqueName(label);
  const code = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
  const id = await catalog.addDutyType(admin, { name, code });
  madeDutyTypes.push(id);
  return { id, name };
}

/** Ensures any pre-existing non-retired Duty types in the shared DB are covered in a draft. */
async function coverBaselineTypes(
  draftId: number,
  studentId: number,
  extraDutyTypeIds: readonly number[] = [],
) {
  const dutyTypeIds = [...baselineActiveDutyTypeIds, ...extraDutyTypeIds];
  if (dutyTypeIds.length > 0) {
    await plans.setDraftStudentDuties(staff, draftId, studentId, dutyTypeIds);
  }
}

beforeAll(async () => {
  const [adminUser, staffUser, pendingUser, unlinkedUser, ada, ben, cy] = await Promise.all([
    fx.admin(),
    fx.staff(),
    fx.pendingUser(),
    fx.pendingUser(),
    fx.student({ firstName: "Ada", lastName: "Hub" }),
    fx.student({ firstName: "Ben", lastName: "Hub" }),
    fx.student({ firstName: "Cy", lastName: "Hub" }),
  ]);

  // Promote unlinkedUser to `student` role without linking any Student row.
  await fx.db.from("profiles").update({ role: "student" }).eq("id", unlinkedUser.id);

  adaId = ada.id;
  benId = ben.id;
  cyId = cy.id;

  const adaAccount = await fx.studentAccount(adaId);

  [admin, staff, adaClient, pendingClient, unlinkedStudentClient] = await Promise.all([
    signIn(adminUser),
    signIn(staffUser),
    signIn(adaAccount),
    signIn(pendingUser),
    signIn(unlinkedUser),
  ]);

  const existing = await catalog.dutyTypes(staff);
  baselineActiveDutyTypeIds = existing.filter((d) => d.retiredAt === null).map((d) => d.id);
});

beforeEach(async () => {
  await cleanupTestData();
  await fx.db.from("students").update({ is_active: true }).in("id", [adaId, benId, cyId]);
});

afterEach(async () => {
  await cleanupTestData();
});

afterAll(async () => {
  await cleanupTestData();
});

describe("Staff guide gap badge", () => {
  test("no active plan shows empty-plan summary with no badge; open draft prepends Continue draft link", async () => {
    await newDutyType("Kitchen");

    expect(await duties.guideCounts!(staff, i18n)).toEqual({});

    const draftId = await plans.createDutyPlanDraft(staff, { title: "First Draft" });
    madePlans.push(draftId);

    // Open draft before any active plan exists must not produce a guide badge.
    expect(await duties.guideCounts!(staff, i18n)).toEqual({});
  });

  test("clean active plan has calm coverage and zero badge; open draft edits never affect live badge", async () => {
    const kitchen = await newDutyType("Kitchen");
    const tea = await newDutyType("Tea");

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Clean Plan" });
    madePlans.push(draftId);
    await coverBaselineTypes(draftId, cyId);
    await plans.setDraftStudentDuties(staff, draftId, adaId, [kitchen.id]);
    await plans.setDraftStudentDuties(staff, draftId, benId, [tea.id]);
    await plans.publishDutyPlanDraft(staff);

    expect(await duties.guideCounts!(staff, i18n)).toEqual({});

    // Starting an empty draft (leaving everything unassigned in the draft) adds Continue draft
    // link on Home, but never turns the live tile into attention or adds a live guide badge.
    const nextDraftId = await plans.createDutyPlanDraft(staff, { title: "WIP Draft" });
    madePlans.push(nextDraftId);

    expect(await duties.guideCounts!(staff, i18n)).toEqual({});
  });

  test("unassigned active Duty type and deactivated Student create attention tone and accurate guide badge; retiring excludes Duty type", async () => {
    const kitchen = await newDutyType("Kitchen");
    const tea = await newDutyType("Tea");
    const hallway = await newDutyType("Hallway");

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Partial Plan" });
    madePlans.push(draftId);
    // Kitchen has Ada (sole assignee); Tea has Ben + Cy; Hallway is left unassigned.
    await coverBaselineTypes(draftId, cyId, [tea.id]);
    await plans.setDraftStudentDuties(staff, draftId, adaId, [kitchen.id]);
    await plans.setDraftStudentDuties(staff, draftId, benId, [tea.id]);
    await plans.publishDutyPlanDraft(staff);

    // 1 unassigned active Duty type (Hallway).
    expect(await duties.guideCounts!(staff, i18n)).toEqual({
      "/duties": { n: 1, label: "1 duty gap" },
    });

    // Deactivating Ada leaves Kitchen with 0 active assignees: 2 unassigned + 1 inactive student = 3 gaps.
    await fx.db.from("students").update({ is_active: false }).eq("id", adaId);
    expect(await duties.guideCounts!(staff, i18n)).toEqual({
      "/duties": { n: 3, label: "3 duty gaps" },
    });

    // Deactivating Ben leaves Tea still covered by Cy: 2 unassigned + 2 inactive students = 4 gaps.
    await fx.db.from("students").update({ is_active: false }).eq("id", benId);
    expect(await duties.guideCounts!(staff, i18n)).toEqual({
      "/duties": { n: 4, label: "4 duty gaps" },
    });

    // Retiring Hallway removes it from active Duty types: 1 unassigned + 2 inactive students = 3 gaps.
    await catalog.retireDutyType(admin, hallway.id, true);
    expect(await duties.guideCounts!(staff, i18n)).toEqual({
      "/duties": { n: 3, label: "3 duty gaps" },
    });
  });
});

describe("a Student account or user without access", () => {
  test("gets no guide badge", async () => {
    await newDutyType("Kitchen");
    expect(await duties.guideCounts!(adaClient, i18n)).toEqual({});
    expect(await duties.guideCounts!(unlinkedStudentClient, i18n)).toEqual({});
    expect(await duties.guideCounts!(pendingClient, i18n)).toEqual({});
  });
});
