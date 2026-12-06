// A Student account's own attendance through `modules/attendance/my-attendance.ts` against the
// local stack (docs/CONTEXT.md, "My attendance"; ADR 0010, ADR 0012): own marks from saved Roll
// calls only, the 4-week Attendance rate with current Mark weights, and nothing for anyone else.
// The stack is shared, so each test uses its own students (and its own marks for weight changes).
import { beforeAll, describe, expect, test } from "vitest";
import { backdateRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localToDate } from "@/lib/time";
import { mondayAlignedFourWeeks } from "@/modules/attendance/four-weeks";
import * as lists from "@/modules/attendance/lists";
import { myAttendance } from "@/modules/attendance/my-attendance";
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
      ["mark_code", "mark_color", "mark_id", "mark_key", "mark_name", "roll_call_id", "started_at", "title"],
    );
    expect(JSON.stringify(await myAttendance(client))).not.toContain("Overslept");
  });
});
