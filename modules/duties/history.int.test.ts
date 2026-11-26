// Duties Core History integration tests against the local Supabase stack (Spec #134, Ticket #139):
// verifies zero audit rows for unpublished drafts, exact audit rows on publish and active-plan
// Duty type retirement, Student History JSON filtering, and preserved Duty type name snapshots
// even after a Duty type is retired and renamed.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import {
  mentionedIds,
  type Action,
  type HistoryEntry,
  type HistoryNames,
  type RowData,
} from "@/lib/history";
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

async function newDutyType(label: string) {
  const name = uniqueName(label);
  const id = await catalog.addDutyType(admin, { name });
  madeDutyTypes.push(id);
  return { id, name };
}

async function latestAuditId(client: UserClient): Promise<number> {
  const { data, error } = await client
    .from("audit_log")
    .select("id")
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`audit_log read failed: ${error.message}`);
  return data?.id ?? 0;
}

describe("Duties in History", () => {
  test("draft edits and discards stay out of History; publish and active-plan retirements appear under Duties and Student History with preserved names", async () => {
    const kitchen = await newDutyType("KitchenHist");
    const tea = await newDutyType("TeaHist");
    const hallway = await newDutyType("HallwayHist");

    const studentNames: Record<number, string> = {
      [adaId]: "Ada History",
      [benId]: "Ben History",
      [cyId]: "Cy History",
    };
    const names: HistoryNames = {
      student: (id) => studentNames[id] ?? `Student ${id}`,
      group: (id) => `Group ${id}`,
    };

    // 1. Draft create, title edit, assignment edits, and discard produce ZERO audit rows.
    const mark0 = await latestAuditId(staff1);
    const abandoned = await plans.createDutyPlanDraft(staff1, { title: "Abandoned Draft" });
    madePlans.push(abandoned);
    await plans.updateDraftTitle(staff1, abandoned, "Edited Draft");
    await plans.addDraftAssignment(staff1, abandoned, kitchen.id, adaId);
    await plans.removeDraftAssignment(staff1, abandoned, kitchen.id, adaId);
    await plans.discardDutyPlanDraft(staff1, abandoned);

    const { data: afterDraft, error: draftErr } = await staff1
      .from("audit_log")
      .select("id, table_name")
      .gt("id", mark0)
      .in("table_name", history.tables({ module: "duties", kind: "dutyPlans" }));
    expect(draftErr).toBeNull();
    expect(afterDraft).toEqual([]);

    // 2. First publish: Ada -> Kitchen & Tea, Ben -> Tea, Cy -> none.
    const plan1 = await plans.createDutyPlanDraft(staff1, { title: "December 2026" });
    madePlans.push(plan1);
    await plans.addDraftAssignment(staff1, plan1, kitchen.id, adaId);
    await plans.addDraftAssignment(staff1, plan1, tea.id, adaId);
    await plans.addDraftAssignment(staff1, plan1, tea.id, benId);
    await plans.publishDutyPlanDraft(staff1);

    // 3. Second publish as staff2: Ada -> Kitchen only (updated), Ben -> cleared (deleted), Cy -> unchanged (none).
    const plan2 = await plans.createDutyPlanDraft(staff2, { copyFromPlanId: plan1, title: "January 2027" });
    madePlans.push(plan2);
    await plans.removeDraftAssignment(staff2, plan2, tea.id, adaId);
    await plans.removeDraftAssignment(staff2, plan2, tea.id, benId);
    await plans.publishDutyPlanDraft(staff2);

    // 4. Open Draft 3 with Ben -> Hallway (draft-only), then retire Hallway (should write ZERO duty_assignments rows).
    const draft3 = await plans.createDutyPlanDraft(staff2, { copyFromPlanId: plan2, title: "Draft 3" });
    madePlans.push(draft3);
    await plans.addDraftAssignment(staff2, draft3, hallway.id, benId);

    const markBeforeDraftRetire = await latestAuditId(staff1);
    await catalog.retireDutyType(admin, hallway.id, true);
    const { data: draftRetireLogs } = await staff1
      .from("audit_log")
      .select("id, table_name")
      .gt("id", markBeforeDraftRetire)
      .eq("table_name", "duty_assignments");
    expect(draftRetireLogs).toEqual([]);

    // 5. Retire Kitchen (active on Plan 2 for Ada AND on Draft 3 for Ada -> exactly ONE duty_assignments removal for Ada).
    await catalog.retireDutyType(admin, kitchen.id, true);

    // Restore and rename Kitchen afterwards to verify History still reads the preserved snapshot name.
    await catalog.retireDutyType(admin, kitchen.id, false);
    await catalog.updateDutyType(admin, kitchen.id, { name: uniqueName("KitchenRenamed") });

    // Query audit_log the exact same way Core History page does when filtering by Duties + Student Ada.
    const { data: adaRows, error: adaErr } = await staff1
      .from("audit_log")
      .select("id, table_name, row_id, action, actor_id, old_data, new_data")
      .gt("id", mark0)
      .in("table_name", history.tables({ module: "duties", student: true }))
      .or(`new_data->>student_id.eq.${adaId},old_data->>student_id.eq.${adaId}`)
      .order("id", { ascending: true });
    expect(adaErr).toBeNull();
    expect(adaRows).toHaveLength(3);
    expect(adaRows!.map((r) => [r.table_name, r.action, r.actor_id])).toEqual([
      ["duty_assignments", "insert", staff1Id],
      ["duty_assignments", "update", staff2Id],
      ["duty_assignments", "delete", adminId],
    ]);

    const adaEntries: HistoryEntry[] = adaRows!.map((r) => ({
      table: r.table_name,
      action: r.action as Action,
      before: r.old_data as RowData | null,
      after: r.new_data as RowData | null,
    }));

    // mentionedIds must extract numeric student_id from both new_data and old_data.
    expect(mentionedIds(adaEntries, ["student_id"])).toEqual([adaId]);

    // Entry 0 (first publish): insert Kitchen & Tea with original Kitchen name preserved.
    expect(history.subject("duty_assignments", adaEntries[0].after!)).toEqual({ type: "student", id: adaId });
    expect(history.summary("duty_assignments", adaEntries[0].after!, i18n, names)).toBe(
      `Ada History · ${kitchen.name}, ${tea.name} · December 2026`,
    );

    // Entry 1 (second publish): update diff lists only duty_names with preserved original names.
    expect(history.changes(adaEntries[1])).toEqual(["duty_names"]);
    expect(history.value(i18n, names, "duty_assignments", "duty_names", adaEntries[1].before!.duty_names)).toBe(
      `${kitchen.name}, ${tea.name}`,
    );
    expect(history.value(i18n, names, "duty_assignments", "duty_names", adaEntries[1].after!.duty_names)).toBe(
      kitchen.name,
    );

    // Entry 2 (active-plan retirement): delete entry preserves original Kitchen name even after rename.
    expect(history.subject("duty_assignments", adaEntries[2].before!)).toEqual({ type: "student", id: adaId });
    expect(history.summary("duty_assignments", adaEntries[2].before!, i18n, names)).toBe(
      `Ada History · ${kitchen.name} · January 2027 · duty type retired`,
    );

    // Student History filter for Ben returns insert (Plan 1) and delete (cleared on Plan 2), not Hallway draft retire.
    const { data: benRows } = await staff1
      .from("audit_log")
      .select("action, old_data, new_data")
      .gt("id", mark0)
      .in("table_name", history.tables({ module: "duties", student: true }))
      .or(`new_data->>student_id.eq.${benId},old_data->>student_id.eq.${benId}`)
      .order("id", { ascending: true });
    expect(benRows!.map((r) => r.action)).toEqual(["insert", "delete"]);

    // Unchanged Cy has ZERO duty_assignments rows.
    const { data: cyRows } = await staff1
      .from("audit_log")
      .select("id")
      .gt("id", mark0)
      .in("table_name", history.tables({ module: "duties", student: true }))
      .or(`new_data->>student_id.eq.${cyId},old_data->>student_id.eq.${cyId}`);
    expect(cyRows).toEqual([]);

    // Both published plans appear under Duties -> Duty plans.
    const { data: planRows } = await staff1
      .from("audit_log")
      .select("row_id, action, actor_id, new_data")
      .gt("id", mark0)
      .eq("table_name", "duty_plans")
      .in("row_id", [plan1, plan2])
      .order("id", { ascending: true });
    expect(planRows).toHaveLength(2);
    expect(planRows![0]).toMatchObject({ row_id: plan1, action: "insert", actor_id: staff1Id });
    expect(planRows![1]).toMatchObject({ row_id: plan2, action: "insert", actor_id: staff2Id });
    expect(history.summary("duty_plans", planRows![0].new_data as RowData, i18n, names)).toContain("December 2026");
    expect(history.summary("duty_plans", planRows![0].new_data as RowData, i18n, names)).toContain("2 duties covered");
    expect(history.summary("duty_plans", planRows![0].new_data as RowData, i18n, names)).toContain("2 students");
  });
});
