// Duties' part of staff Home against the local Supabase stack: the active Duty plan in brief.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import * as catalog from "./duty-types";
import * as plans from "./plans";
import { loadDutyPlanPart } from "./staff-home";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const madeTypes: number[] = [];
let admin: UserClient;
let staff: UserClient;
let adaId: number;
let benId: number;

const ctx = () => ({ supabase: staff, i18n, viewer: null as never, now: new Date() });

async function cleanup() {
  await fx.db.from("duty_plans").delete().in("status", ["draft", "active"]);
  if (madeTypes.length > 0) await fx.db.from("duty_types").delete().in("id", madeTypes);
  madeTypes.length = 0;
}

beforeAll(async () => {
  const [adminUser, staffUser, ada, ben] = await Promise.all([
    fx.admin(),
    fx.staff(),
    fx.student({ firstName: "Ada", lastName: "Home" }),
    fx.student({ firstName: "Ben", lastName: "Home" }),
  ]);
  adaId = ada.id;
  benId = ben.id;
  [admin, staff] = await Promise.all([signIn(adminUser), signIn(staffUser)]);
});
beforeEach(cleanup);
afterEach(cleanup);
afterAll(cleanup);

describe("staff Home duty plan part", () => {
  test("no active plan loads null areas, even with a draft open", async () => {
    expect(await loadDutyPlanPart(ctx())).toEqual({ areas: null });
    await plans.createDutyPlanDraft(staff, { title: "Draft" });
    expect(await loadDutyPlanPart(ctx())).toEqual({ areas: null });
  });

  test("the active plan lists codes, names and students, flagging inactive ones", async () => {
    const name = uniqueName("Brief");
    const code = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
    const id = await catalog.addDutyType(admin, { name, code });
    madeTypes.push(id);
    const baseline = (await catalog.dutyTypes(staff)).filter((d) => d.retiredAt === null && d.id !== id);

    const draftId = await plans.createDutyPlanDraft(staff, { title: "Plan" });
    await plans.setDraftStudentDuties(staff, draftId, adaId, [id, ...baseline.map((d) => d.id)]);
    await plans.setDraftStudentDuties(staff, draftId, benId, [id]);
    await plans.publishDutyPlanDraft(staff);
    await fx.db.from("students").update({ is_active: false }).eq("id", benId);

    const { areas } = await loadDutyPlanPart(ctx());
    const duty = areas!.flatMap((a) => a.duties).find((d) => d.dutyTypeId === id)!;
    expect(duty.code).toBe(code);
    expect(duty.name).toBe(name);
    expect(duty.students.map((s) => [s.id, s.name.split(" ")[0], s.isActive])).toEqual([
      [adaId, "Ada", true],
      [benId, "Ben", false],
    ]);
    await fx.db.from("students").update({ is_active: true }).eq("id", benId);
  });
});
