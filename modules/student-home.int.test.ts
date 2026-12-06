// A Student account's Home (ADR 0012), read through the Module registry against the local stack:
// which parts appear for one signed-in Student account, in which column and order, and what they
// hold. Later parts (open Roll calls, pinned Announcements, Duties, My attendance) add their cases
// here. Rendering isn't tested; each part's data is.
import { describe, expect, test } from "vitest";
import { setupFixtures, signIn, type TestUser } from "@/integration/fixtures";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import type { StudentHomeContext } from "@/lib/student-home";
import { localDayKey, localToDate, localWeekday, nextDayKey } from "@/lib/time";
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

type Calendar = {
  from: string;
  to: string;
  days: { day: string; marks: { rollCallId: number; title: string; mark: { name: string; color: string } }[] }[];
  legend: { name: string; code: string; color: string }[];
  empty: string | null;
};

const MINUTE = 60_000;


describe("a Student account's Home", () => {
  test("shows today and tomorrow in the main column, then Duties' summary in the side column", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });

    const parts = await studentHome(ctx);

    expect(parts.map((p) => [p.column, p.id])).toEqual([
      ["main", "today"],
      ["main", "tomorrow"],
      ["side", "duties-summary"],
      ["side", "my-attendance"],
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

  test("shows the last 4 weeks of the student's marks as a calendar, one block per marked Roll call in time order, with a legend", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const marks = await fx.seededMarks();
    // Monday three weeks before this week's Monday, through today (facility days).
    const today = localDayKey(ctx.now);
    let from = today;
    for (let i = 0; i < 21 + localWeekday(ctx.now) - 1; i++) from = localDayKey(new Date(localToDate(`${from}T12:00`).getTime() - 86_400_000));
    const window = { from, to: today };
    const evening = await fx.savedRollCall(student.id, marks.absent.id, localToDate(`${today}T00:20`).toISOString());
    const morning = await fx.savedRollCall(student.id, marks.present.id, localToDate(`${today}T00:10`).toISOString());
    const first = await fx.savedRollCall(student.id, marks.excused.id, localToDate(`${window.from}T08:00`).toISOString());
    // The minute before the 4 weeks: on the My attendance page, not in the calendar.
    await fx.savedRollCall(student.id, marks.absent.id, new Date(localToDate(`${window.from}T00:00`).getTime() - MINUTE).toISOString());

    const part = (await studentHome(ctx)).find((p) => p.id === "my-attendance");
    const calendar = part?.data as Calendar;

    expect(part?.column).toBe("side");
    expect([calendar.from, calendar.to]).toEqual([window.from, window.to]);
    expect(calendar.days[0].day).toBe(window.from);
    expect(calendar.days.at(-1)?.day).toBe(today);
    expect(calendar.days).toHaveLength(21 + localWeekday(ctx.now));
    expect(calendar.days[0].marks.map((m) => m.rollCallId)).toEqual([first]);
    expect(calendar.days.at(-1)?.marks.map((m) => [m.rollCallId, m.mark.name])).toEqual([
      [morning, marks.present.name],
      [evening, marks.absent.name],
    ]);
    expect(calendar.days.slice(1, -1).every((d) => d.marks.length === 0)).toBe(true);
    expect(calendar.legend.map((m) => m.name).toSorted()).toEqual(
      [marks.present.name, marks.absent.name, marks.excused.name].toSorted(),
    );
    expect(calendar.empty).toBeNull();
  });

  test("shows an empty calendar saying so when the student has no marks", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });

    const calendar = (await studentHome(ctx)).find((p) => p.id === "my-attendance")?.data as Calendar;

    expect(calendar.days).toHaveLength(21 + localWeekday(ctx.now));
    expect(calendar.days.every((d) => d.marks.length === 0)).toBe(true);
    expect(calendar.legend).toEqual([]);
    expect(calendar.empty).toBe("No roll calls yet");
  });
});
