// A Student account's own attendance through `modules/attendance/my-attendance.ts` against the
// local stack (docs/CONTEXT.md, "My attendance"; ADR 0010, ADR 0012): own marks from saved Roll
// calls only, the 4-week Attendance rate with current Mark weights, and nothing for anyone else.
// The stack is shared, so each test uses its own students (and its own marks for weight changes).
import { beforeAll, describe, expect, test } from "vitest";
import { backdateRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type TestUser, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localToDate } from "@/lib/time";
import { mondayAlignedFourWeeks } from "@/modules/attendance/four-weeks";
import * as lists from "@/modules/attendance/lists";
import { myAttendance } from "@/modules/attendance/my-attendance";
import { studentHomeParts, type Calendar } from "@/modules/attendance/my-attendance-calendar";
import * as report from "@/modules/attendance/report";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const { t } = i18n;

let staff: UserClient;
let admin: UserClient;
let marks: Awaited<ReturnType<typeof fx.seededMarks>>;

beforeAll(async () => {
  [staff, admin, marks] = await Promise.all([fx.staff().then(signIn), fx.admin().then(signIn), fx.seededMarks()]);
});

/** Takes a Roll call: each student with their mark (null for unmarked), saved unless `open`. */
async function take(marked: [studentId: number, markId: number | null][], { open = false, titleId }: { open?: boolean; titleId?: number } = {}) {
  const title = titleId ?? (await fx.rollCallTitle("Mine")).id;
  const id = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: marked.map(([s]) => s) });
  for (const [studentId, markId] of marked) if (markId !== null) await rollCalls.setMark(staff, id, studentId, markId);
  if (!open) await rollCalls.save(staff, id);
  return id;
}

async function account(studentId: number) {
  return signIn(await fx.studentAccount(studentId));
}

function studentViewer(user: TestUser, studentId: number) {
  return {
    id: user.id,
    email: user.email,
    fullName: "Test Student",
    role: "student" as const,
    studentId,
    rollCallTaker: false,
  };
}

describe("myAttendance", () => {
  test("lists the student's own mark from a saved Roll call and not a classmate's", async () => {
    const [ada, ben] = await Promise.all([fx.student(), fx.student()]);
    const title = await fx.rollCallTitle("Evening");
    const id = await take([[ada.id, marks.present.id], [ben.id, marks.absent.id]], { titleId: title.id });

    const mine = await myAttendance(await account(ada.id));

    expect(mine.rollCalls).toEqual([
      {
        rollCallId: id,
        title: title.name,
        startedAt: expect.any(String),
        mark: { id: marks.present.id, key: "present", name: marks.present.name, code: marks.present.code, color: marks.present.color },
      },
    ]);
    expect(mine.rate).toEqual({ percent: 100, counted: 1 });
  });

  test("leaves open Roll calls and unmarked rows out and lists the rest newest first", async () => {
    const ada = await fx.student();
    const first = await take([[ada.id, marks.absent.id]]);
    await take([[ada.id, null]]); // Unmarked
    const second = await take([[ada.id, marks.present.id]]);
    await take([[ada.id, marks.absent.id]], { open: true });

    const mine = await myAttendance(await account(ada.id));

    expect(mine.rollCalls.map((r) => r.rollCallId)).toEqual([second, first]);
    expect(mine.rate).toEqual({ percent: 50, counted: 2 });
  });

  test("shows a mark corrected after saving as the corrected mark", async () => {
    const ada = await fx.student();
    const id = await take([[ada.id, marks.absent.id]]);
    await rollCalls.setMark(staff, id, ada.id, marks.present.id);

    const mine = await myAttendance(await account(ada.id));

    expect(mine.rollCalls.map((r) => r.mark.id)).toEqual([marks.present.id]);
    expect(mine.rate).toEqual({ percent: 100, counted: 1 });
  });

  test("leaves Not counted marks out of the rate, and has no rate with nothing counted", async () => {
    const [ada, ben] = await Promise.all([fx.student(), fx.student()]);
    await take([[ada.id, marks.present.id], [ben.id, marks.excused.id]]);
    await take([[ada.id, marks.excused.id], [ben.id, marks.excused.id]]);
    await take([[ada.id, marks.absent.id]]);

    const [adaMine, benMine] = await Promise.all([myAttendance(await account(ada.id)), myAttendance(await account(ben.id))]);

    expect(adaMine.rollCalls).toHaveLength(3);
    expect(adaMine.rate).toEqual({ percent: 50, counted: 2 });
    expect(benMine.rollCalls).toHaveLength(2);
    expect(benMine.rate).toBeNull();
    expect(benMine.levels).toEqual(await lists.rateLevels(staff));
  });

  test("a student with no marks gets an empty list and no rate", async () => {
    const ada = await fx.student();

    const mine = await myAttendance(await account(ada.id));

    expect(mine.rollCalls).toEqual([]);
    expect(mine.rate).toBeNull();
    expect(mine.levels).not.toBeNull();
  });

  test("lists marks older than 4 weeks but leaves them out of the rate", async () => {
    const ada = await fx.student();
    const now = new Date();
    const old = await take([[ada.id, marks.absent.id]]);
    const recent = await take([[ada.id, marks.present.id]]);
    // The Monday 3 weeks before this week's starts the window; the Sunday before it is outside.
    const { from } = mondayAlignedFourWeeks(now);
    const before = new Date(localToDate(`${from}T00:00`).getTime() - 60_000).toISOString();
    backdateRollCalls({ [old]: before });

    const mine = await myAttendance(await account(ada.id), { now });

    expect(mine.rollCalls.map((r) => r.rollCallId)).toEqual([recent, old]);
    expect(mine.rate).toEqual({ percent: 100, counted: 1 });
  });

  test("matches the staff rate for the same 4 weeks and follows a Mark weight change (ADR 0010)", async () => {
    const ada = await fx.student();
    const late = await fx.rollCallMark("Late");
    await lists.updateMark(admin, late.id, { ...late, weight: 75 });
    await take([[ada.id, marks.present.id]]);
    await take([[ada.id, marks.present.id]]);
    await take([[ada.id, late.id]]);
    await take([[ada.id, marks.absent.id]]);
    await take([[ada.id, marks.excused.id]]);
    const client = await account(ada.id);

    const mine = await myAttendance(client);
    const staffView = await report.ofStudent(staff, i18n, ada.id, mine.window);

    // (100 + 100 + 75 + 0) / 4
    expect(mine.rate).toEqual({ percent: 68.75, counted: 4 });
    expect(mine.rate).toEqual(staffView?.rate);
    expect(mine.levels).toEqual(staffView?.levels);

    await lists.updateMark(admin, late.id, { ...late, weight: 25 });
    expect((await myAttendance(client)).rate).toEqual({ percent: 56.25, counted: 4 });

    // A rate that isn't a round number agrees to the last bit.
    await take([[ada.id, late.id]]);
    await take([[ada.id, marks.present.id]]);
    const [sixths, staffSixths] = await Promise.all([myAttendance(client), report.ofStudent(staff, i18n, ada.id, mine.window)]);
    expect(sixths.rate).toEqual(staffSixths?.rate);
    expect(sixths.rate).toEqual({ percent: 350 / 6, counted: 6 });
  });

  test("evaluates the rate over the active Cycle covering now (in Europe/Berlin) and agrees with staff", async () => {
    const ada = await fx.student();
    const late = await fx.rollCallMark("Cycle Late");
    await lists.updateMark(admin, late.id, { ...late, weight: 75 });
    await fx.cycle("2097-04-05", "2097-04-28");
    const now = localToDate("2097-04-20T12:00");

    const beforeCycle = await take([[ada.id, marks.absent.id]]);
    const onFirstDay = await take([[ada.id, marks.present.id]]);
    const insideNotCounted = await take([[ada.id, marks.excused.id]]);
    const onLastDay = await take([[ada.id, late.id]]);
    const afterCycle = await take([[ada.id, marks.absent.id]]);
    backdateRollCalls({
      [beforeCycle]: localToDate("2097-04-04T23:55").toISOString(),
      [onFirstDay]: localToDate("2097-04-05T00:05").toISOString(),
      [insideNotCounted]: localToDate("2097-04-15T10:00").toISOString(),
      [onLastDay]: localToDate("2097-04-28T23:55").toISOString(),
      [afterCycle]: localToDate("2097-04-29T00:05").toISOString(),
    });

    const adaClient = await account(ada.id);
    const [mine, staffStudent, staffReport, staffPanel] = await Promise.all([
      myAttendance(adaClient, { now }),
      report.ofStudent(staff, i18n, ada.id, {}, { now }),
      report.read(staff, i18n, {}, { now }),
      report.forStudentPanel(staff, ada.id, { now }),
    ]);
    const staffRow = staffReport.rows.find((r) => r.studentId === ada.id);

    expect(mine.window).toEqual({ from: "2097-04-05", to: "2097-04-28" });
    expect(mine.windowSource).toBe("cycle");
    expect(staffStudent?.filters.period).toEqual(mine.window);
    expect(staffReport.filters.period).toEqual(mine.window);
    expect(staffPanel?.period).toEqual(mine.window);
    // (100 + 75) / 2; excused is not counted, and marks just outside firstDay/lastDay are excluded.
    expect(mine.rate).toEqual({ percent: 87.5, counted: 2 });
    expect(mine.rate).toEqual(staffStudent?.rate);
    expect(mine.rate).toEqual(staffRow?.rate);
    expect(mine.rate).toEqual(staffPanel?.rate);
    expect(mine.levels).toEqual(staffStudent?.levels);
    expect(mine.levels).toEqual(staffPanel?.levels);
    // Full marked Roll call timeline remains returned regardless of Cycle bounds.
    expect(mine.rollCalls.map((r) => r.rollCallId)).toEqual([
      afterCycle,
      onLastDay,
      insideNotCounted,
      onFirstDay,
      beforeCycle,
    ]);
  });

  test("falls back to the Monday-aligned 4-week window when no Cycle covers now and switches at Europe/Berlin midnight", async () => {
    const ada = await fx.student();
    await fx.cycle("2097-06-05", "2097-06-20");
    await fx.cycle("2097-06-25", "2097-06-25"); // Single-day Cycle
    const client = await account(ada.id);

    const beforeStart = await take([[ada.id, marks.absent.id]]);
    const insideCycle = await take([[ada.id, marks.present.id]]);
    const singleDay = await take([[ada.id, marks.present.id]]);
    backdateRollCalls({
      [beforeStart]: localToDate("2097-06-04T12:00").toISOString(),
      [insideCycle]: localToDate("2097-06-15T12:00").toISOString(),
      [singleDay]: localToDate("2097-06-25T12:00").toISOString(),
    });

    // 2097-06-04 23:30 Berlin (21:30 UTC): Cycle hasn't started yet -> 4-week fallback (Tue 4 Jun -> Mon 13 May .. Tue 4 Jun).
    const beforeMidnight = await myAttendance(client, { now: new Date("2097-06-04T21:30:00Z") });
    expect(beforeMidnight.window).toEqual({ from: "2097-05-13", to: "2097-06-04" });
    expect(beforeMidnight.windowSource).toBe("fourWeeks");
    expect(beforeMidnight.rate).toEqual({ percent: 0, counted: 1 });

    // 2097-06-05 00:30 Berlin (22:30 UTC on 4 Jun): Cycle is now active.
    const afterStartMidnight = await myAttendance(client, { now: new Date("2097-06-04T22:30:00Z") });
    expect(afterStartMidnight.window).toEqual({ from: "2097-06-05", to: "2097-06-20" });
    expect(afterStartMidnight.windowSource).toBe("cycle");
    expect(afterStartMidnight.rate).toEqual({ percent: 100, counted: 1 });

    // 2097-06-21 00:30 Berlin (22:30 UTC on 20 Jun): gap day after Cycle -> 4-week fallback (Fri 21 Jun -> Mon 27 May .. Fri 21 Jun).
    const afterEndMidnight = await myAttendance(client, { now: new Date("2097-06-20T22:30:00Z") });
    expect(afterEndMidnight.window).toEqual({ from: "2097-05-27", to: "2097-06-21" });
    expect(afterEndMidnight.windowSource).toBe("fourWeeks");
    // Includes both 2097-06-04 (absent) and 2097-06-15 (present) inside the 4-week window.
    expect(afterEndMidnight.rate).toEqual({ percent: 50, counted: 2 });

    // Single-day Cycle covers only its own day.
    const onSingleDay = await myAttendance(client, { now: localToDate("2097-06-25T15:00") });
    expect(onSingleDay.window).toEqual({ from: "2097-06-25", to: "2097-06-25" });
    expect(onSingleDay.windowSource).toBe("cycle");
    expect(onSingleDay.rate).toEqual({ percent: 100, counted: 1 });
  });

  test("keeps Student Home's 4-week calendar unchanged even while an active Cycle covers now", async () => {
    const ada = await fx.student();
    const user = await fx.studentAccount(ada.id);
    const client = await signIn(user);
    // Cycle starts earlier than the 4-week grid ending Mon 2097-09-02 (grid is 2097-08-12 .. 2097-09-02).
    await fx.cycle("2097-08-01", "2097-09-10");
    const now = localToDate("2097-09-02T12:00");

    const inCycleBeforeFourWeeks = await take([[ada.id, marks.absent.id]]);
    const inBoth = await take([[ada.id, marks.present.id]]);
    backdateRollCalls({
      [inCycleBeforeFourWeeks]: localToDate("2097-08-05T12:00").toISOString(),
      [inBoth]: localToDate("2097-08-20T12:00").toISOString(),
    });

    const mine = await myAttendance(client, { now });
    expect(mine.window).toEqual({ from: "2097-08-01", to: "2097-09-10" });
    expect(mine.windowSource).toBe("cycle");
    expect(mine.rate).toEqual({ percent: 50, counted: 2 });

    const homeCalendarPart = studentHomeParts[0];
    const loaded = await homeCalendarPart.load({
      supabase: client,
      i18n,
      viewer: studentViewer(user, ada.id),
      studentId: ada.id,
      now,
    });
    const calendar = loaded?.data as Calendar;
    expect(calendar.from).toBe("2097-08-12");
    expect(calendar.to).toBe("2097-09-02");
    expect(calendar.days).toHaveLength(22);
    expect(calendar.days.flatMap((d) => d.marks).map((m) => m.rollCallId)).toEqual([inBoth]);
  });
});

describe("my_attendance and my_rate_levels", () => {
  let ada: { id: number };
  let saved: number;
  const clients: Record<"student" | "staff" | "pending" | "inactive", UserClient> = {} as never;

  beforeAll(async () => {
    const [student, ben, gone] = await Promise.all([fx.student(), fx.student(), fx.student()]);
    ada = student;
    saved = await take([[ada.id, marks.present.id], [ben.id, marks.absent.id], [gone.id, marks.present.id]]);
    [clients.student, clients.inactive, clients.pending] = await Promise.all([account(ada.id), account(gone.id), fx.pendingUser().then(signIn)]);
    clients.staff = staff;
    await fx.db.from("students").update({ is_active: false }).eq("id", gone.id);
  });

  test.each<{ caller: keyof typeof clients; rows: () => [rollCallId: number, weight: number | null][]; levels: number }>([
    { caller: "student", rows: () => [[saved, marks.present.weight]], levels: 1 },
    { caller: "staff", rows: () => [], levels: 0 },
    { caller: "pending", rows: () => [], levels: 0 },
    { caller: "inactive", rows: () => [], levels: 0 },
  ])("a $caller caller gets their own rows with current weights and levels only as a Student", async ({ caller, rows, levels }) => {
    const client = clients[caller];
    const [{ data: mine }, { data: rateLevels }] = await Promise.all([client.rpc("my_attendance"), client.rpc("my_rate_levels")]);

    expect((mine ?? []).map((r) => [Number(r.roll_call_id), r.weight])).toEqual(rows());
    expect(rateLevels ?? []).toHaveLength(levels);
  });
});

describe("myAttendance for anyone else", () => {
  test("staff, admins, pending users, unlinked accounts and inactive Students get nothing", async () => {
    const [ada, ben] = await Promise.all([fx.student(), fx.student()]);
    await take([[ada.id, marks.present.id], [ben.id, marks.absent.id]]);
    const [adaClient, benUser, pending] = await Promise.all([account(ada.id), fx.studentAccount(ben.id), fx.pendingUser().then(signIn)]);
    const benClient = await signIn(benUser);
    await fx.db.from("students").update({ is_active: false }).eq("id", ada.id);
    await fx.db.from("profiles").update({ student_id: null }).eq("id", benUser.id);

    for (const client of [staff, admin, pending, adaClient, benClient]) {
      expect(await myAttendance(client)).toMatchObject({ rollCalls: [], rate: null, levels: null });
    }

    // Even when an active Cycle covers `now`, blocked accounts cannot read Cycles via RLS and stay on the 4-week fallback.
    await fx.cycle("2097-10-01", "2097-10-31");
    const duringCycle = localToDate("2097-10-15T12:00");
    for (const blocked of [pending, adaClient, benClient]) {
      expect(await myAttendance(blocked, { now: duringCycle })).toMatchObject({
        windowSource: "fourWeeks",
        rollCalls: [],
        rate: null,
        levels: null,
      });
    }
  });

  test("a Roll call taker gets only their own rows", async () => {
    const [tia, ben] = await Promise.all([fx.student(), fx.student()]);
    const taker = await signIn(await fx.rollCallTaker(tia.id));
    const saved = await take([[tia.id, marks.absent.id], [ben.id, marks.present.id]]);
    await take([[tia.id, marks.present.id], [ben.id, marks.absent.id]], { open: true });

    const mine = await myAttendance(taker);

    expect(mine.rollCalls.map((r) => [r.rollCallId, r.mark.id])).toEqual([[saved, marks.absent.id]]);
    expect(mine.rate).toEqual({ percent: 0, counted: 1 });
  });

  test("never returns notes, who marked or the Prefilled flag", async () => {
    const ada = await fx.student();
    const id = await rollCalls.start(staff, t, { titleId: (await fx.rollCallTitle("Notes")).id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.setMark(staff, id, ada.id, marks.absent.id);
    await rollCalls.setNote(staff, id, ada.id, "Overslept");
    await rollCalls.save(staff, id);
    const client = await account(ada.id);

    const { data } = await client.rpc("my_attendance");

    expect(data).toHaveLength(1);
    expect(Object.keys(data![0]).sort()).toEqual(
      ["mark_code", "mark_color", "mark_id", "mark_key", "mark_name", "roll_call_id", "started_at", "title", "weight"],
    );
    expect(JSON.stringify(await myAttendance(client))).not.toContain("Overslept");
  });
});
