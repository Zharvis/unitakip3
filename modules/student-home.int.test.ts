// A Student account's Home (ADR 0012), read through the Module registry against the local stack:
// which parts appear for one signed-in Student account, in which column and order, and what they
// hold. Later parts (open Roll calls, pinned Announcements, Duties, My attendance) add their cases
// here. Rendering isn't tested; each part's data is.
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type TestUser, type UserClient } from "@/integration/fixtures";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import type { StudentHomeContext } from "@/lib/student-home";
import { localDayKey, localToDate, nextDayKey } from "@/lib/time";
import { studentHome } from "@/modules/registry";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

const viewer = (user: TestUser, studentId: number, rollCallTaker = false): User => ({
  id: user.id,
  email: user.email,
  fullName: "Test",
  role: "student",
  studentId,
  rollCallTaker,
});

/**
 * A Student account of a new Student and what Home is read with, at `now`; with `taker`, the
 * account holds the Roll call taker grant (ADR 0008).
 */
async function homeOf(options: Parameters<typeof fx.student>[0] & { taker?: boolean } = {}, now = new Date()) {
  const { taker = false, ...studentOptions } = options;
  const student = await fx.student(studentOptions);
  const user = await (taker ? fx.rollCallTaker(student.id) : fx.studentAccount(student.id));
  const ctx: StudentHomeContext = {
    supabase: await signIn(user),
    i18n,
    viewer: viewer(user, student.id, taker),
    studentId: student.id,
    now,
  };
  return { student, ctx };
}

type Today = { note: string | null; now: { block: { label: string } } | null; rest: { block: { label: string } }[] };
type Tomorrow = { blocks: { block: { label: string }; startsAt: string }[] };

const MINUTE = 60_000;

describe("a Student account's Home", () => {
  test("shows today and tomorrow in the main column, then Duties' summary in the side column", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });

    const parts = await studentHome(ctx);

    expect(parts.map((p) => [p.column, p.id])).toEqual([
      ["main", "today"],
      ["main", "tomorrow"],
      ["side", "duties-summary"],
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

  test("keeps Duties' summary in the side column, saying when the student has no Duties", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });

    const duties = (await studentHome(ctx)).find((p) => p.id === "duties-summary");

    expect(duties?.column).toBe("side");
    expect(duties?.data).toEqual({ line: "No duties assigned" });
  });
});

type OpenRollCalls = { id: number; title: string; href: string }[];

describe("open Roll calls on a Student account's Home", () => {
  let staff: UserClient;
  beforeAll(async () => {
    staff = await fx.staff().then(signIn);
  });
  // Deleted after each test, so a later one can see none open.
  const started: number[] = [];
  afterEach(async () => {
    const { error } = await staff.from("roll_calls").delete().in("id", started.splice(0));
    expect(error).toBeNull();
  });

  /**
   * Staff start an open Roll call for a new student, under a title of its own, scoped as `kind`
   * (straight through the database: this file sits outside Attendance and reads it only through
   * the registry).
   */
  async function openRollCall(kind: "selection" | "location" = "selection") {
    const [ada, title] = await Promise.all([fx.student({ firstName: "Ada" }), fx.rollCallTitle("Home roll call")]);
    const { data: id, error } = await staff.rpc("start_roll_call", {
      p_title_id: title.id,
      p_scope_kind: kind,
      p_scope_label: kind === "location" ? (await fx.location("Home place")).name : "",
      p_students: [{ student_id: ada.id }],
    });
    expect(error).toBeNull();
    started.push(id!);
    return { id, title };
  }

  const openCount = async () =>
    (await staff.from("roll_calls").select("id", { count: "exact", head: true }).eq("status", "open")).count ?? 0;

  test("puts a Roll call taker's open Roll calls at the very top, each opening that Roll call", async () => {
    const { ctx } = await homeOf({ outsidePaused: true, taker: true });
    const { id, title } = await openRollCall();

    const parts = await studentHome(ctx);

    expect(parts[0]).toMatchObject({ id: "open-roll-calls", column: "main" });
    expect((parts[0].data as OpenRollCalls).find((rc) => rc.id === id)).toEqual({
      id,
      title: title.name,
      href: `/attendance/${id}`,
      startedAt: expect.any(String),
    });
  });

  test("never shows a Roll call taker a Roll call scoped to a Location", async () => {
    const { ctx } = await homeOf({ outsidePaused: true, taker: true });
    const scoped = await openRollCall("location");
    const other = await openRollCall();

    const open = (await studentHome(ctx)).find((p) => p.id === "open-roll-calls")?.data as OpenRollCalls;

    expect(open.map((rc) => rc.id)).toContain(other.id);
    expect(open.map((rc) => rc.id)).not.toContain(scoped.id);
  });

  test("never shows the section to a Student account without the grant, even while one is open", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });
    await openRollCall();

    expect((await studentHome(ctx)).map((p) => p.id)).not.toContain("open-roll-calls");
  });

  test("hides the section from a Roll call taker while none is open", async (t) => {
    const { ctx } = await homeOf({ outsidePaused: true, taker: true });
    // The stack is shared: another run's open Roll call would show here.
    if ((await openCount()) > 0) t.skip("another Roll call is open in this database");

    expect((await studentHome(ctx)).map((p) => p.id)).not.toContain("open-roll-calls");
  });
});
