// A Student account's Home (ADR 0012), read through the Module registry against the local stack:
// which parts appear for one signed-in Student account, in which column and order, and what they
// hold. Later parts (open Roll calls, pinned Announcements, My attendance) add their cases here.
// Rendering isn't tested; each part's data is. The Duties cases publish Duty plans, so like the
// Duties suites they clear the singleton draft and active Duty plans before and after.
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type TestUser } from "@/integration/fixtures";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import type { StudentHomeContext } from "@/lib/student-home";
import { localDayKey, localToDate, nextDayKey } from "@/lib/time";
import { studentHome } from "@/modules/registry";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

const viewer = (user: TestUser, studentId: number): User => ({
  id: user.id,
  email: user.email,
  fullName: "Test",
  role: "student",
  studentId,
  rollCallTaker: false,
});

/** A Student account of a new Student and what Home is read with, at `now`. */
async function homeOf(options: Parameters<typeof fx.student>[0] = {}, now = new Date()) {
  const student = await fx.student(options);
  const user = await fx.studentAccount(student.id);
  const ctx: StudentHomeContext = { supabase: await signIn(user), i18n, viewer: viewer(user, student.id), studentId: student.id, now };
  return { student, ctx };
}

type Today = { note: string | null; now: { block: { label: string } } | null; rest: { block: { label: string } }[] };
type Tomorrow = { blocks: { block: { label: string }; startsAt: string }[] };

const MINUTE = 60_000;

describe("a Student account's Home", () => {
  test("shows today and tomorrow in the main column, then the student's Duties in the side column", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });

    const parts = await studentHome(ctx);

    expect(parts.map((p) => [p.column, p.id])).toEqual([
      ["main", "today"],
      ["main", "tomorrow"],
      ["side", "duties"],
    ]);
  });

  test("shows the Block the student is in now and the rest of today", async () => {
    const now = new Date(Math.floor(Date.now() / MINUTE) * MINUTE);
    const { student, ctx } = await homeOf({ outsidePaused: true }, now);
    const hall = await fx.location("Hall");
    await fx.exception(student.id, {
      startsAt: new Date(now.getTime() - 30 * MINUTE).toISOString(),
      endsAt: new Date(now.getTime() + 30 * MINUTE).toISOString(),
      locationId: hall.id,
      title: "Exam",
    });

    const today = (await studentHome(ctx)).find((p) => p.id === "today")?.data as Today;

    expect(today.now?.block.label).toBe("Exam");
    expect(today.rest.map((b) => b.block.label)).toContain("Exam");
  });

  test("previews tomorrow's Blocks", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const hall = await fx.location("Hall");
    const tomorrow = nextDayKey(localDayKey(ctx.now));
    await fx.exception(student.id, {
      startsAt: localToDate(`${tomorrow}T10:00`).toISOString(),
      endsAt: localToDate(`${tomorrow}T11:00`).toISOString(),
      locationId: hall.id,
      title: "Field trip",
    });

    const preview = (await studentHome(ctx)).find((p) => p.id === "tomorrow")?.data as Tomorrow;

    expect(preview.blocks.find((b) => b.block.label === "Field trip")?.startsAt).toBe(localToDate(`${tomorrow}T10:00`).toISOString());
    expect(preview.blocks.every((b) => localDayKey(b.startsAt) === tomorrow)).toBe(true);
  });

  test("puts My week's paused note over today while the student's Uni plan is paused", async () => {
    const paused = await homeOf({ outsidePaused: true });
    const running = await homeOf({ outsidePaused: false });

    const note = async (ctx: StudentHomeContext) =>
      ((await studentHome(ctx)).find((p) => p.id === "today")?.data as Today).note;

    expect(await note(paused.ctx)).toBe(
      "Your uni plan is paused for you, so uni classes don’t show up. Ask staff if this is wrong.",
    );
    // Holiday mode, switched on by staff or by a Holiday period, would put its own note there instead.
    const other = await note(running.ctx);
    expect(other === null || other.startsWith("Holiday mode") || other.startsWith("It’s the holidays")).toBe(true);
  });

  test("says \"No duties\" when the student has no Duties, rather than hiding them", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });

    const duties = (await studentHome(ctx)).find((p) => p.id === "duties");

    expect(duties?.column).toBe("side");
    expect(duties?.data).toEqual({ duties: [], empty: "No duties" });
  });
});

describe("a Student account's Duties on Home", () => {
  const madePlans: number[] = [];
  const madeDutyTypes: number[] = [];

  async function clearDutyPlans() {
    if (madePlans.length > 0) await fx.db.from("duty_plans").delete().in("id", madePlans.splice(0));
    await fx.db.from("duty_plans").delete().in("status", ["draft", "active"]);
  }

  beforeEach(clearDutyPlans);
  afterAll(async () => {
    await clearDutyPlans();
    if (madeDutyTypes.length > 0) await fx.db.from("duty_types").delete().in("id", madeDutyTypes);
  });

  /** A Duty type in the default Duty area, at `position` within it. */
  async function dutyType(name: string, position: number) {
    const area = await fx.db.from("duty_areas").select("id").eq("is_default", true).single();
    const code = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
    const row = { name: `${name} ${code}`, code, area_id: area.data!.id, position };
    const { data, error } = await fx.db.from("duty_types").insert(row).select("id, name").single();
    if (error) throw error;
    madeDutyTypes.push(data.id);
    return data;
  }

  /** A Duty plan in `status`, giving each Student the listed Duty types. */
  async function dutyPlan(status: "draft" | "active", duties: [studentId: number, dutyTypeIds: number[]][]) {
    const { data, error } = await fx.db.from("duty_plans").insert({ status: "draft", title: status }).select("id").single();
    if (error) throw error;
    madePlans.push(data.id);
    const rows = duties.flatMap(([studentId, ids]) =>
      ids.map((id) => ({ duty_plan_id: data.id, student_id: studentId, duty_type_id: id })),
    );
    const assigned = await fx.db.from("duty_assignments").insert(rows);
    if (assigned.error) throw assigned.error;
    if (status === "active") {
      const published = { status, published_at: new Date().toISOString() } as const;
      const publish = await fx.db.from("duty_plans").update(published).eq("id", data.id);
      if (publish.error) throw publish.error;
    }
  }

  const dutiesOn = async (ctx: StudentHomeContext) => (await studentHome(ctx)).find((p) => p.id === "duties")?.data;

  test("lists the student's own Duty types on the active Duty plan, in Duty order, and not a draft's", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const other = await fx.student();
    const kitchen = await dutyType("Kitchen", 9001);
    const tea = await dutyType("Tea", 9002);
    const hallway = await dutyType("Hallway", 9003);

    await dutyPlan("active", [
      [student.id, [tea.id, kitchen.id]],
      [other.id, [hallway.id]],
    ]);
    await dutyPlan("draft", [[student.id, [hallway.id]]]);

    expect(await dutiesOn(ctx)).toEqual({
      duties: [
        { dutyTypeId: kitchen.id, dutyName: kitchen.name },
        { dutyTypeId: tea.id, dutyName: tea.name },
      ],
      empty: null,
    });
  });

  test("says \"No duties\" when the active Duty plan gives the student none", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });
    const other = await fx.student();
    const kitchen = await dutyType("Kitchen", 9001);

    await dutyPlan("active", [[other.id, [kitchen.id]]]);

    expect(await dutiesOn(ctx)).toEqual({ duties: [], empty: "No duties" });
  });
});
