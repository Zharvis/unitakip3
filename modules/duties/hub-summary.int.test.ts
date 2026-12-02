// Duties' tile on Home (for Staff and Student accounts) and Staff guide gap count badge through
// the Module registry (`hubSummary` and `guideCounts`), against the local Supabase stack.
// Cleans up test Duty plans and Duty types via service_role (`fx.db`) so singleton draft/active
// slots never collide with other integration suites.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type TestUser, type UserClient } from "@/integration/fixtures";
import { linkedStudentId } from "@/lib/access";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import { registry } from "@/modules/registry";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const duties = registry.find((e) => e.manifest.id === "duties")!;

const viewer = (user: TestUser, role: User["role"], studentId: number | null = null): User => ({
  id: user.id,
  email: user.email,
  fullName: "Test",
  role,
  studentId,
  rollCallTaker: false,
});

const madePlans: number[] = [];
const madeDutyTypes: number[] = [];

let admin: UserClient;
let adminViewer: User;
let staff: UserClient;
let staffViewer: User;
let adaClient: UserClient;
let adaUser: TestUser;
let adaViewer: User;
let benClient: UserClient;
let benViewer: User;
let pendingClient: UserClient;
let pendingViewer: User;
let unlinkedStudentClient: UserClient;
let unlinkedStudentViewer: User;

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

  const [adaAccount, benAccount] = await Promise.all([
    fx.studentAccount(adaId),
    fx.studentAccount(benId),
  ]);
  adaUser = adaAccount;

  [admin, staff, adaClient, benClient, pendingClient, unlinkedStudentClient] = await Promise.all([
    signIn(adminUser),
    signIn(staffUser),
    signIn(adaAccount),
    signIn(benAccount),
    signIn(pendingUser),
    signIn(unlinkedUser),
  ]);

  adminViewer = viewer(adminUser, "admin");
  staffViewer = viewer(staffUser, "staff");
  adaViewer = viewer(adaAccount, "student", adaId);
  benViewer = viewer(benAccount, "student", benId);
  pendingViewer = viewer(pendingUser, "pending", null);
  unlinkedStudentViewer = viewer(unlinkedUser, "student", null);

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

describe("Staff Home tile and guide gap badge", () => {
  test("no active plan shows empty-plan summary with no badge; open draft prepends Continue draft link", async () => {
    await newDutyType("Kitchen");

    const withoutDraft = await duties.hubSummary(staff, i18n, staffViewer);
    expect(withoutDraft).toEqual({ line: "No duty plan published yet" });
    expect(await duties.guideCounts!(staff, i18n)).toEqual({});

    const draftId = await plans.createDutyPlanDraft(staff, { title: "First Draft" });
    madePlans.push(draftId);

    const withDraft = await duties.hubSummary(admin, i18n, adminViewer);
    expect(withDraft).toEqual({
      line: "No duty plan published yet",
      links: [{ label: "Continue draft", href: "/duties/draft" }],
    });
    // Open draft before any active plan exists must not produce a guide badge.
    expect(await duties.guideCounts!(staff, i18n)).toEqual({});
  });

  test("clean active plan has calm coverage and zero badge; open draft edits never affect live badge", async () => {
    const kitchen = await newDutyType("Kitchen");
    const tea = await newDutyType("Tea");
    const total = baselineActiveDutyTypeIds.length + 2;

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Clean Plan" });
    madePlans.push(draftId);
    await coverBaselineTypes(draftId, cyId);
    await plans.setDraftStudentDuties(staff, draftId, adaId, [kitchen.id]);
    await plans.setDraftStudentDuties(staff, draftId, benId, [tea.id]);
    await plans.publishDutyPlanDraft(staff);

    expect(await duties.hubSummary(staff, i18n, staffViewer)).toEqual({
      line: `All ${total} duties covered`,
    });
    expect(await duties.guideCounts!(staff, i18n)).toEqual({});

    // Starting an empty draft (leaving everything unassigned in the draft) adds Continue draft
    // link on Home, but never turns the live tile into attention or adds a live guide badge.
    const nextDraftId = await plans.createDutyPlanDraft(staff, { title: "WIP Draft" });
    madePlans.push(nextDraftId);

    expect(await duties.hubSummary(staff, i18n, staffViewer)).toEqual({
      line: `All ${total} duties covered`,
      links: [{ label: "Continue draft", href: "/duties/draft" }],
    });
    expect(await duties.guideCounts!(staff, i18n)).toEqual({});
  });

  test("unassigned active Duty type and deactivated Student create attention tone and accurate guide badge; retiring excludes Duty type", async () => {
    const kitchen = await newDutyType("Kitchen");
    const tea = await newDutyType("Tea");
    const hallway = await newDutyType("Hallway");
    const total = baselineActiveDutyTypeIds.length + 3;

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Partial Plan" });
    madePlans.push(draftId);
    // Kitchen has Ada (sole assignee); Tea has Ben + Cy; Hallway is left unassigned.
    await coverBaselineTypes(draftId, cyId, [tea.id]);
    await plans.setDraftStudentDuties(staff, draftId, adaId, [kitchen.id]);
    await plans.setDraftStudentDuties(staff, draftId, benId, [tea.id]);
    await plans.publishDutyPlanDraft(staff);

    // 1 unassigned active Duty type (Hallway).
    expect(await duties.hubSummary(staff, i18n, staffViewer)).toEqual({
      line: `${total - 1} of ${total} duties covered · 1 unassigned`,
      tone: "attention",
    });
    expect(await duties.guideCounts!(staff, i18n)).toEqual({
      "/duties": { n: 1, label: "1 duty gap" },
    });

    // Deactivating Ada leaves Kitchen with 0 active assignees: 2 unassigned + 1 inactive student = 3 gaps.
    await fx.db.from("students").update({ is_active: false }).eq("id", adaId);
    expect(await duties.hubSummary(staff, i18n, staffViewer)).toEqual({
      line: `${total - 2} of ${total} duties covered · 2 unassigned · 1 inactive student`,
      tone: "attention",
    });
    expect(await duties.guideCounts!(staff, i18n)).toEqual({
      "/duties": { n: 3, label: "3 duty gaps" },
    });

    // Deactivating Ben leaves Tea still covered by Cy: 2 unassigned + 2 inactive students = 4 gaps.
    await fx.db.from("students").update({ is_active: false }).eq("id", benId);
    expect(await duties.hubSummary(staff, i18n, staffViewer)).toEqual({
      line: `${total - 2} of ${total} duties covered · 2 unassigned · 2 inactive students`,
      tone: "attention",
    });
    expect(await duties.guideCounts!(staff, i18n)).toEqual({
      "/duties": { n: 4, label: "4 duty gaps" },
    });

    // Retiring Hallway removes it from active Duty types: 1 unassigned + 2 inactive students = 3 gaps.
    await catalog.retireDutyType(admin, hallway.id, true);
    expect(await duties.hubSummary(staff, i18n, staffViewer)).toEqual({
      line: `${total - 2} of ${total - 1} duties covered · 1 unassigned · 2 inactive students`,
      tone: "attention",
    });
    expect(await duties.guideCounts!(staff, i18n)).toEqual({
      "/duties": { n: 3, label: "3 duty gaps" },
    });
  });
});

describe("Student Home tile and privacy boundaries", () => {
  test("shows 'No duties assigned' before publish and never leaks draft assignments", async () => {
    const kitchen = await newDutyType("Kitchen");

    expect(await duties.hubSummary(adaClient, i18n, adaViewer)).toEqual({
      line: "No duties assigned",
    });

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Unpublished Draft" });
    madePlans.push(draftId);
    await plans.setDraftStudentDuties(staff, draftId, adaId, [kitchen.id]);

    // Draft assignment stays invisible on Student Home.
    expect(await duties.hubSummary(adaClient, i18n, adaViewer)).toEqual({
      line: "No duties assigned",
    });
    // Student accounts never get a guide badge.
    expect(await duties.guideCounts!(adaClient, i18n)).toEqual({});
  });

  test("shows only the Student's own active Duty name(s) in order and ignores drafts, archives, and others", async () => {
    const kitchen = await newDutyType("Kitchen");
    const tea = await newDutyType("Tea");
    const hallway = await newDutyType("Hallway");

    const plan1Id = await plans.createDutyPlanDraft(staff, { title: "Plan 1" });
    madePlans.push(plan1Id);
    await plans.setDraftStudentDuties(staff, plan1Id, adaId, [tea.id, kitchen.id]);
    await plans.setDraftStudentDuties(staff, plan1Id, cyId, [hallway.id]);
    await plans.publishDutyPlanDraft(staff);

    // Ada sees Kitchen, Tea (in Duty type display order) — never Cy's Hallway.
    expect(await duties.hubSummary(adaClient, i18n, adaViewer)).toEqual({
      line: `${kitchen.name}, ${tea.name}`,
    });
    // Ben has no duties on the active plan.
    expect(await duties.hubSummary(benClient, i18n, benViewer)).toEqual({
      line: "No duties assigned",
    });

    // Editing a new draft that removes Ada and assigns Ben does not change Student Home before publish.
    const plan2Id = await plans.createDutyPlanDraft(staff, { title: "Plan 2" });
    madePlans.push(plan2Id);
    await plans.setDraftStudentDuties(staff, plan2Id, benId, [hallway.id]);

    expect(await duties.hubSummary(adaClient, i18n, adaViewer)).toEqual({
      line: `${kitchen.name}, ${tea.name}`,
    });
    expect(await duties.hubSummary(benClient, i18n, benViewer)).toEqual({
      line: "No duties assigned",
    });

    // After publishing Plan 2, Plan 1 is archived and never leaks; Ada is cleared and Ben sees Hallway.
    await plans.publishDutyPlanDraft(staff);
    expect(await duties.hubSummary(adaClient, i18n, adaViewer)).toEqual({
      line: "No duties assigned",
    });
    expect(await duties.hubSummary(benClient, i18n, benViewer)).toEqual({
      line: hallway.name,
    });
  });

  test("returns null for unlinked, deactivated Student accounts and pending users", async () => {
    expect(await duties.hubSummary(unlinkedStudentClient, i18n, unlinkedStudentViewer)).toBeNull();
    expect(await duties.hubSummary(pendingClient, i18n, pendingViewer)).toBeNull();
    expect(await duties.guideCounts!(unlinkedStudentClient, i18n)).toEqual({});
    expect(await duties.guideCounts!(pendingClient, i18n)).toEqual({});

    await fx.db.from("students").update({ is_active: false }).eq("id", adaId);
    const deactivatedStudentId = await linkedStudentId(adaClient, "student");
    expect(deactivatedStudentId).toBeNull();
    expect(
      await duties.hubSummary(adaClient, i18n, viewer(adaUser, "student", deactivatedStudentId)),
    ).toBeNull();
  });
});
