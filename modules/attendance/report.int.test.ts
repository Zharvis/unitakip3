// Attendance reporting through `modules/attendance/report.ts` against the local stack: the facility
// Report (`report.read`), one student's attendance history (`report.ofStudent`) and the Student
// panel — the shared saved-cell fetch, period clamping and Europe/Berlin DST bounds, the Group/Club
// filter, inactive Students, Blocks and RLS isolation. How a load becomes rows, sections, columns,
// sorting and rates is the pure Report model's (report-model.test.ts).
// The stack is shared, so each test looks at Roll calls under its own titles or its own students.
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { backdateRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as cyclesServer from "@/lib/cycles-server";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey, localToDate } from "@/lib/time";
import * as lists from "@/modules/attendance/lists";
import * as report from "@/modules/attendance/report";
import type { ReportRow } from "@/modules/attendance/report-model";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const { t } = i18n;

let staff: UserClient;
let admin: UserClient;
let marks: Awaited<ReturnType<typeof fx.seededMarks>>;

const today = localDayKey(new Date());
const todayQuery = { from: today, to: today };

beforeAll(async () => {
  [staff, admin, marks] = await Promise.all([
    fx.staff().then(signIn),
    fx.admin().then(signIn),
    fx.seededMarks(),
  ]);
});

/** Takes a Roll call under `titleId`: each student with their mark (null for unmarked), saved unless `open`. */
async function take(titleId: number, marked: [studentId: number, markId: number | null][], { open = false } = {}) {
  const { id } = await rollCalls.start(staff, t, { titleId, scope: { kind: "selection" }, studentIds: marked.map(([s]) => s) });
  for (const [studentId, markId] of marked) if (markId !== null) await rollCalls.setMark(staff, id, studentId, markId);
  if (!open) await rollCalls.save(staff, id);
  return id;
}

const backdate = backdateRollCalls;

const title = async () => (await fx.rollCallTitle("Report")).id;
const byStudent = (rows: ReportRow[]) => new Map(rows.map((r) => [r.studentId, r]));

const createdCycleIds: number[] = [];
async function createCycle(firstDay: string, lastDay: string) {
  const row = await fx.cycle(firstDay, lastDay);
  createdCycleIds.push(row.id);
  return { id: row.id, firstDay: row.first_day, lastDay: row.last_day };
}

afterEach(async () => {
  if (createdCycleIds.length > 0) {
    const ids = createdCycleIds.splice(0, createdCycleIds.length);
    const { error } = await fx.db.from("cycles").delete().in("id", ids);
    if (error) throw new Error(`Cycle cleanup failed: ${error.message}`);
  }
});

describe("report.read", () => {
  test("loads saved Roll calls once and builds rows, the matrix and its rates from them, inactive Students included", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id], [ben.id, null]]);
    await take(titleId, [[ada.id, marks.present.id]]);
    await take(titleId, [[ada.id, marks.absent.id]]);
    await take(titleId, [[ada.id, marks.absent.id], [ben.id, marks.present.id]], { open: true });
    await fx.db.from("students").update({ is_active: false }).eq("id", ben.id);

    const res = await report.read(staff, i18n, { ...todayQuery, title: titleId });

    expect(res.rows).toHaveLength(2);
    expect(byStudent(res.rows).get(ada.id)).toEqual({
      studentId: ada.id,
      publicId: ada.public_id,
      firstName: "Ada",
      lastName: ada.last_name,
      name: `Ada ${ada.last_name}`,
      isActive: true,
      groupId: null,
      rollCalls: 3,
      unmarked: 0,
      counts: { [marks.present.id]: 2, [marks.absent.id]: 1 },
      rate: { percent: 200 / 3, counted: 3 },
    });
    expect(byStudent(res.rows).get(ben.id)).toMatchObject({
      isActive: false,
      rollCalls: 1,
      unmarked: 1,
      counts: {},
      rate: null,
    });
    expect(res.overallAverage).toBeCloseTo(200 / 3);
    expect(res.headed).toBe(false);
    expect(res.levels).toEqual(await lists.rateLevels(staff));
    // Saved roll calls only (3, not the open 4th), oldest -> newest, with per-roll-call rates and cells.
    expect(res.matrix.rollCalls).toHaveLength(3);
    expect(res.matrix.rollCalls.every((rc) => /^[0-9a-hjkmnp-tv-z]{6}$/.test(rc.publicId))).toBe(true);
    expect(res.matrix.rollCalls.map((rc) => res.rollCallRates[rc.id])).toEqual([100, 100, 0]);
    expect(res.matrix.days).toHaveLength(1);
    expect(Object.keys(res.matrix.cells[ada.id] ?? {})).toHaveLength(3);
    expect(Object.values(res.matrix.cells[ben.id] ?? {})).toEqual([null]);
  });

  test("resolves default month, reversed ranges, invalid URL params and repeated params", async () => {
    const ada = await fx.student();
    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id]]);

    // 31 Oct 2026 23:30 UTC is 1 Nov 2026 00:30 in Europe/Berlin.
    const novNow = new Date("2026-10-31T23:30:00Z");
    const defaulted = await report.read(
      staff,
      i18n,
      { from: "2026-02-30", to: "nope", title: "999999", group: "bad", sort: "bogus" },
      { now: novNow },
    );
    expect(defaulted.filters).toEqual({
      period: { from: "2026-11-01", to: "2026-11-30" },
      titleId: null,
      groupId: null,
      groupPublicId: null,
      sort: "name",
    });

    // Reversed range is swapped; repeated params take their first value.
    const swapped = await report.read(staff, i18n, {
      from: [today, "2020-01-01"],
      to: "2020-01-01",
      title: [String(titleId), "999999"],
      sort: ["rate", "name"],
    });
    expect(swapped.filters).toEqual({
      period: { from: "2020-01-01", to: today },
      titleId,
      groupId: null,
      groupPublicId: null,
      sort: "rate",
    });
    expect(swapped.rows).toHaveLength(1);

    // Outside the period yields no rows.
    const outside = await report.read(staff, i18n, { from: "2020-01-01", to: "2020-01-31", title: titleId });
    expect(outside.rows).toEqual([]);
    expect(outside.overallAverage).toBeNull();
  });

  test("the Group or Club filter narrows to its Members now via public_id and ignores invalid values", async () => {
    const [ada, ben, cem] = await Promise.all([fx.student(), fx.student(), fx.student()]);
    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id], [ben.id, marks.present.id], [cem.id, marks.absent.id]]);
    const group = await fx.group("Report group", [ada.id]);
    const club = await fx.club("Report club", [ben.id, cem.id]);

    const readGroup = (groupParam: string) =>
      report.read(staff, i18n, { ...todayQuery, title: titleId, group: groupParam });
    const ids = async (groupParam: string) =>
      (await readGroup(groupParam)).rows.map((r) => r.studentId).sort((a, b) => a - b);

    const groupReport = await readGroup(group.public_id);
    expect(groupReport.filters).toMatchObject({ groupId: group.id, groupPublicId: group.public_id });
    expect(groupReport.rows.map((r) => r.studentId)).toEqual([ada.id]);
    expect(await ids(club.public_id)).toEqual([ben.id, cem.id].sort((a, b) => a - b));

    // Legacy numeric, uppercase, malformed, and unknown public_ids are ignored (showing everyone).
    for (const bad of [String(group.id), group.public_id.toUpperCase(), "i12345", "abc12", "000000"]) {
      const unfiltered = await readGroup(bad);
      expect(unfiltered.filters).toMatchObject({ groupId: null, groupPublicId: null });
      expect(unfiltered.rows).toHaveLength(3);
    }

    // Membership as it is now, not at the Roll call.
    await fx.db.from("group_members").delete().eq("group_id", club.id).eq("student_id", cem.id);
    expect(await ids(club.public_id)).toEqual([ben.id]);
  });

  test("shows an empty Report to a Student account, a pending user or a Roll call taker who can read their own Roll call", async () => {
    const [ada, ben] = await Promise.all([fx.student(), fx.student()]);
    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id]]);
    const taker = await signIn(await fx.rollCallTaker(ben.id));
    const { id: own } = await rollCalls.start(taker, t, { titleId, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
    await rollCalls.setMark(taker, own, ada.id, marks.present.id);
    await rollCalls.save(taker, own);
    // Under RLS the taker reads their own saved Roll call's rows, so only the staff check keeps the Report from them.
    expect((await report.savedCells(taker, { period: todayQuery, titleId })).cells).not.toEqual([]);

    for (const client of [await signIn(await fx.studentAccount(ada.id)), await signIn(await fx.pendingUser()), taker]) {
      const res = await report.read(client, i18n, { ...todayQuery, title: titleId });
      expect(res.rows).toEqual([]);
      expect(res.sections).toEqual([]);
      expect(res.columns).toEqual([]);
      expect(res.overallAverage).toBeNull();
      expect(res.matrix.rollCalls).toEqual([]);
      expect(res.cycles).toEqual([]);
    }
  });

  test("defaults to the Cycle covering now (Europe/Berlin), falls back to calendar month outside Cycles, lets explicit from/to override, and returns Cycles newest-first", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const titleId = await title();
    const pastCycle = await createCycle("2096-01-10", "2096-02-09");
    const activeCycle = await createCycle("2096-03-05", "2096-04-04");
    const singleCycle = await createCycle("2096-04-20", "2096-04-20");

    const beforeCycle = await take(titleId, [[ada.id, marks.absent.id]]);
    const insideFirstDay = await take(titleId, [[ada.id, marks.present.id]]);
    const insideLastDay = await take(titleId, [[ada.id, marks.present.id]]);
    const afterCycle = await take(titleId, [[ada.id, marks.absent.id]]);
    backdate({
      [beforeCycle]: "2096-03-04T22:59:00Z", // 2096-03-04 23:59 CET (just outside activeCycle)
      [insideFirstDay]: "2096-03-04T23:00:00Z", // 2096-03-05 00:00 CET (firstDay of activeCycle)
      [insideLastDay]: "2096-04-04T21:59:00Z", // 2096-04-04 23:59 CEST (lastDay of activeCycle)
      [afterCycle]: "2096-04-04T22:00:00Z", // 2096-04-05 00:00 CEST (just outside activeCycle)
    });

    // Exact firstDay and lastDay boundaries resolve to activeCycle and include only its Roll calls.
    for (const now of [new Date("2096-03-04T23:00:00Z"), new Date("2096-04-04T21:59:00Z")]) {
      const res = await report.read(staff, i18n, { title: titleId }, { now });
      expect(res.filters.period).toEqual({ from: "2096-03-05", to: "2096-04-04" });
      expect(byStudent(res.rows).get(ada.id)).toMatchObject({ rollCalls: 2, rate: { percent: 100, counted: 2 } });

      const mine = new Set([pastCycle.id, activeCycle.id, singleCycle.id]);
      expect(res.cycles.filter((c) => mine.has(c.id))).toEqual([singleCycle, activeCycle, pastCycle]);
      for (let i = 1; i < res.cycles.length; i++) {
        expect(res.cycles[i - 1].firstDay >= res.cycles[i].firstDay).toBe(true);
      }
    }

    // Just before firstDay or just after lastDay falls back to that instant's Berlin calendar month.
    const beforeFallback = await report.read(staff, i18n, { title: titleId }, { now: new Date("2096-03-04T22:59:00Z") });
    expect(beforeFallback.filters.period).toEqual({ from: "2096-03-01", to: "2096-03-31" });
    expect(byStudent(beforeFallback.rows).get(ada.id)).toMatchObject({ rollCalls: 2, rate: { percent: 50, counted: 2 } });

    const afterFallback = await report.read(staff, i18n, { title: titleId }, { now: new Date("2096-04-04T22:00:00Z") });
    expect(afterFallback.filters.period).toEqual({ from: "2096-04-01", to: "2096-04-30" });
    expect(byStudent(afterFallback.rows).get(ada.id)).toMatchObject({ rollCalls: 2, rate: { percent: 50, counted: 2 } });

    // Explicit from/to always override the active Cycle.
    const overridden = await report.read(
      staff,
      i18n,
      { from: "2096-03-01", to: "2096-04-05", title: titleId },
      { now: new Date("2096-03-15T12:00:00Z") },
    );
    expect(overridden.filters.period).toEqual({ from: "2096-03-01", to: "2096-04-05" });
    expect(byStudent(overridden.rows).get(ada.id)).toMatchObject({ rollCalls: 4, rate: { percent: 50, counted: 4 } });
  });
});

describe("report.savedCells", () => {
  // March 2095 in Berlin (CET until the last Sunday): [Mar 1 00:00, Apr 1 00:00) local.
  const period = { from: "2095-03-01", to: "2095-03-31" };
  let ada: { id: number };
  let titleId: number;
  let otherTitleId: number;
  let ids: Record<"open" | "before" | "first" | "last" | "after" | "otherTitle", number>;

  beforeAll(async () => {
    ada = await fx.student({ firstName: "Ada" });
    [titleId, otherTitleId] = await Promise.all([title(), title()]);
    ids = {
      open: await take(titleId, [[ada.id, marks.present.id]], { open: true }),
      before: await take(titleId, [[ada.id, marks.absent.id]]),
      first: await take(titleId, [[ada.id, marks.present.id]]),
      last: await take(titleId, [[ada.id, null]]),
      after: await take(titleId, [[ada.id, marks.absent.id]]),
      otherTitle: await take(otherTitleId, [[ada.id, marks.excused.id]]),
    };
    backdate({
      [ids.open]: localToDate("2095-03-10T12:00").toISOString(),
      [ids.before]: localToDate("2095-02-28T23:59").toISOString(),
      [ids.first]: localToDate("2095-03-01T00:00").toISOString(),
      [ids.last]: localToDate("2095-03-31T23:59").toISOString(),
      [ids.after]: localToDate("2095-04-01T00:00").toISOString(),
      [ids.otherTitle]: localToDate("2095-03-15T12:00").toISOString(),
    });
  });

  test.each<{ label: string; titleOf?: () => number; expected: () => [rollCallId: number, markId: number | null][] }>([
    {
      label: "keeps saved Roll calls started in [from, until) of every title, oldest first",
      expected: () => [[ids.first, marks.present.id], [ids.otherTitle, marks.excused.id], [ids.last, null]],
    },
    {
      label: "narrows to one Roll call title",
      titleOf: () => titleId,
      expected: () => [[ids.first, marks.present.id], [ids.last, null]],
    },
  ])("$label", async ({ titleOf, expected }) => {
    const res = await report.savedCells(staff, { period, titleId: titleOf?.() ?? null, studentIds: [ada.id] });

    expect(res.rollCalls.map((rc) => rc.id)).toEqual(expected().map(([id]) => id));
    expect(res.cells).toEqual(expect.arrayContaining(expected().map(([rollCallId, markId]) => ({ studentId: ada.id, rollCallId, markId }))));
    expect(res.cells).toHaveLength(expected().length);
  });
});

describe("report.ofStudent", () => {
  const start = async (titleId: number, studentIds: number[]) =>
    (await rollCalls.start(staff, t, { titleId, scope: { kind: "selection" }, studentIds })).id;

  test("lists the student's Roll calls in the current month newest first, open ones tagged, with Blocks, notes and retired names", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const facility = await fx.systemLocation("facility");
    const evening = await fx.rollCallTitle("Evening");
    const late = await fx.rollCallMark("Late");

    const first = await start(evening.id, [ada.id, ben.id]);
    await rollCalls.setMark(staff, first, ada.id, late.id);
    await rollCalls.setNote(staff, first, ada.id, "  at the doctor ");
    await rollCalls.save(staff, first);
    await start(evening.id, [ben.id]); // Ada isn't in this one
    const { id: untitled } = await rollCalls.start(staff, t, { titleId: null, scope: { kind: "everyone" }, studentIds: [ada.id] });

    const retiredAt = new Date().toISOString();
    await fx.db.from("roll_call_titles").update({ retired_at: retiredAt }).eq("id", evening.id);
    await fx.db.from("roll_call_marks").update({ retired_at: retiredAt }).eq("id", late.id);

    const page = await report.ofStudent(staff, i18n, ada.id);

    expect(page?.student).toEqual({
      id: ada.id,
      publicId: ada.public_id,
      firstName: "Ada",
      lastName: ada.last_name,
      name: `Ada ${ada.last_name}`,
      isActive: true,
    });
    expect(page?.rollCalls.map((r) => r.rollCallId)).toEqual([untitled, first]);
    expect(page?.rollCalls.every((r) => /^[0-9a-hjkmnp-tv-z]{6}$/.test(r.rollCallPublicId))).toBe(true);
    const [openEntry, savedEntry] = page!.rollCalls;
    expect(openEntry).toMatchObject({
      title: null,
      status: "open",
      mark: null,
      note: null,
      block: { label: facility.name, source: "default", detail: null, location: { name: facility.name, color: facility.color } },
    });
    expect(savedEntry).toMatchObject({
      title: evening.name,
      status: "saved",
      mark: { id: late.id, name: late.name, code: late.code, color: late.color },
      note: "at the doctor",
    });
    expect(Date.parse(openEntry.startedAt)).toBeGreaterThan(Date.parse(savedEntry.startedAt));
  });

  test("filters by facility-local day bounds (Europe/Berlin across DST) and by Roll call title", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const [evening, outing] = await Promise.all([fx.rollCallTitle("Evening"), fx.rollCallTitle("Outing")]);
    const before = await start(evening.id, [ada.id]);
    const first = await start(evening.id, [ada.id]);
    const otherTitle = await start(outing.id, [ada.id]);
    const last = await start(evening.id, [ada.id]);
    const after = await start(evening.id, [ada.id]);
    backdate({
      [before]: "2026-02-28T22:59:00Z", // 23:59 on Feb 28 in Berlin
      [first]: "2026-02-28T23:00:00Z", // midnight on Mar 1 in Berlin (CET)
      [otherTitle]: "2026-03-15T12:00:00Z",
      [last]: "2026-03-31T21:59:00Z", // 23:59 on Mar 31 in Berlin (CEST)
      [after]: "2026-03-31T22:00:00Z", // midnight on Apr 1 in Berlin
    });

    // Without explicit params, defaults to the month of `now` (March 2026).
    const marchAll = await report.ofStudent(staff, i18n, ada.id, {}, { now: new Date("2026-03-10T12:00:00Z") });
    expect(marchAll?.filters).toEqual({ period: { from: "2026-03-01", to: "2026-03-31" }, titleId: null });
    expect(marchAll?.rollCalls.map((r) => r.rollCallId)).toEqual([last, otherTitle, first]);

    // With a title filter, only Roll calls under that title stay.
    const marchEvening = await report.ofStudent(staff, i18n, ada.id, {
      from: "2026-03-01",
      to: "2026-03-31",
      title: evening.id,
    });
    expect(marchEvening?.rollCalls.map((r) => r.rollCallId)).toEqual([last, first]);
  });

  test("works for an inactive Student, returns empty list when in no Roll calls, and null for unknown or Student accounts", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const titleId = await title();

    expect((await report.ofStudent(staff, i18n, ada.id))?.rollCalls).toEqual([]);

    const id = await take(titleId, [[ada.id, marks.present.id]]);
    const account = await signIn(await fx.studentAccount(ada.id));
    expect(await report.ofStudent(account, i18n, ada.id)).toBeNull();

    await fx.db.from("students").update({ is_active: false }).eq("id", ada.id);
    const inactive = await report.ofStudent(staff, i18n, ada.id);
    expect(inactive?.student.isActive).toBe(false);
    expect(inactive?.rollCalls.map((r) => r.rollCallId)).toEqual([id]);

    await fx.db.from("students").delete().eq("id", ada.id);
    expect(await report.ofStudent(staff, i18n, ada.id)).toBeNull();
  });

  test("ofStudentByPublicId resolves a Student by public_id for staff and returns null for non-staff", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id]]);
    const account = await signIn(await fx.studentAccount(ada.id));

    const found = await report.ofStudentByPublicId(staff, i18n, ada.public_id);
    expect(found?.student).toMatchObject({ id: ada.id, publicId: ada.public_id });
    expect(found?.rollCalls).toHaveLength(1);
    expect(await report.ofStudentByPublicId(account, i18n, ada.public_id)).toBeNull();
  });

  test.each([
    ["legacy numeric id", "42"],
    ["uppercase public_id", "K9X2M8"],
    ["disallowed Crockford letter", "i12345"],
    ["too short", "abc12"],
    ["unknown valid public_id", "000000"],
  ])("ofStudentByPublicId returns null for %s (%s)", async (_, raw) => {
    expect(await report.ofStudentByPublicId(staff, i18n, raw)).toBeNull();
  });

  test("defaults to the active Cycle, returns Cycles newest-first, lets explicit from/to override, and keeps Roll calls intact when a Cycle is edited or deleted", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const titleId = await title();
    const earlier = await createCycle("2096-05-01", "2096-05-28");
    const active = await createCycle("2096-06-05", "2096-07-04");
    const upcoming = await createCycle("2096-08-01", "2096-08-25");

    const inMay = await take(titleId, [[ada.id, marks.absent.id]]);
    const inCycle = await take(titleId, [[ada.id, marks.present.id]]);
    const laterInCycle = await take(titleId, [[ada.id, marks.present.id]]);
    backdate({
      [inMay]: "2096-05-20T12:00:00Z",
      [inCycle]: "2096-06-10T12:00:00Z",
      [laterInCycle]: "2096-07-02T12:00:00Z",
    });

    const juneMid = new Date("2096-06-15T12:00:00Z");
    const defaulted = await report.ofStudent(staff, i18n, ada.id, { title: titleId }, { now: juneMid });
    expect(defaulted?.filters.period).toEqual({ from: "2096-06-05", to: "2096-07-04" });
    expect(defaulted?.rollCalls.map((r) => r.rollCallId)).toEqual([laterInCycle, inCycle]);
    expect(defaulted?.rate).toEqual({ percent: 100, counted: 2 });
    const mine = new Set([earlier.id, active.id, upcoming.id]);
    expect(defaulted?.cycles.filter((c) => mine.has(c.id))).toEqual([upcoming, active, earlier]);

    // Explicit from/to overrides the active Cycle.
    const overridden = await report.ofStudent(
      staff,
      i18n,
      ada.id,
      { from: "2096-05-01", to: "2096-07-04", title: titleId },
      { now: juneMid },
    );
    expect(overridden?.filters.period).toEqual({ from: "2096-05-01", to: "2096-07-04" });
    expect(overridden?.rollCalls.map((r) => r.rollCallId)).toEqual([laterInCycle, inCycle, inMay]);
    expect(overridden?.rate).toEqual({ percent: 200 / 3, counted: 3 });

    // Editing or deleting the Cycle leaves Roll calls and marks completely untouched.
    await cyclesServer.update(admin, active.id, { firstDay: "2096-06-05", lastDay: "2096-06-20" });
    const afterEdit = await report.ofStudent(staff, i18n, ada.id, { title: titleId }, { now: juneMid });
    expect(afterEdit?.filters.period).toEqual({ from: "2096-06-05", to: "2096-06-20" });
    expect(afterEdit?.rollCalls.map((r) => r.rollCallId)).toEqual([inCycle]);

    await cyclesServer.remove(admin, active.id);
    const afterDelete = await report.ofStudent(staff, i18n, ada.id, { title: titleId }, { now: juneMid });
    expect(afterDelete?.filters.period).toEqual({ from: "2096-06-01", to: "2096-06-30" });
    expect(afterDelete?.rollCalls.map((r) => r.rollCallId)).toEqual([inCycle]);

    // Original explicit range still reads every Roll call and mark.
    const preserved = await report.ofStudent(staff, i18n, ada.id, { from: "2096-06-05", to: "2096-07-04", title: titleId });
    expect(preserved?.rollCalls.map((r) => r.rollCallId)).toEqual([laterInCycle, inCycle]);
    expect(preserved?.rate).toEqual({ percent: 100, counted: 2 });
  });
});

describe("report.forStudentPanel", () => {
  const march = { now: new Date("2026-03-10T12:00:00Z") };

  test("gives the month's Attendance rate and the Student's latest Roll calls of any month, newest first", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const titleId = await title();
    const january = await take(titleId, [[ada.id, marks.present.id]]);
    const february = await take(titleId, [[ada.id, marks.absent.id]]);
    const first = await take(titleId, [[ada.id, marks.present.id]]);
    const second = await take(titleId, [[ada.id, marks.absent.id]]);
    const third = await take(titleId, [[ada.id, marks.present.id]]);
    const open = await take(titleId, [[ada.id, marks.absent.id]], { open: true });
    backdate({
      [january]: "2026-01-20T12:00:00Z",
      [february]: "2026-02-20T12:00:00Z",
      [first]: "2026-03-02T12:00:00Z",
      [second]: "2026-03-03T12:00:00Z",
      [third]: "2026-03-04T12:00:00Z",
      [open]: "2026-03-05T12:00:00Z",
    });

    const panel = await report.forStudentPanel(staff, ada.id, march);

    expect(panel?.period).toEqual({ from: "2026-03-01", to: "2026-03-31" });
    // March's saved marks: present, absent, present. February's and the open one don't count.
    expect(panel?.rate).toEqual({ percent: 200 / 3, counted: 3 });
    expect(panel?.levels).toEqual(await lists.rateLevels(staff));
    // The latest five, going on into earlier months; January's is past the limit.
    expect(panel?.latest.map((r) => r.rollCallId)).toEqual([open, third, second, first, february]);
    expect(panel?.latest.every((r) => /^[0-9a-hjkmnp-tv-z]{6}$/.test(r.rollCallPublicId))).toBe(true);
    expect(panel?.latest[0]).toMatchObject({ status: "open", mark: { id: marks.absent.id } });
    expect(panel?.latest[1]).toMatchObject({ status: "saved", mark: { id: marks.present.id, name: marks.present.name } });
    expect(new Date(panel!.latest[1].startedAt).toISOString()).toBe("2026-03-04T12:00:00.000Z");
  });

  test("has no rate and nothing to list for a Student in no Roll call, and no rate while nothing is counted", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const titleId = await title();

    expect(await report.forStudentPanel(staff, ada.id)).toMatchObject({ rate: null, latest: [] });

    const excused = await take(titleId, [[ada.id, marks.excused.id]]); // Not counted
    const unmarked = await take(titleId, [[ada.id, null]]);
    const open = await take(titleId, [[ada.id, marks.present.id]], { open: true });

    const panel = await report.forStudentPanel(staff, ada.id);
    expect(panel?.rate).toBeNull();
    expect(panel?.latest.map((r) => [r.rollCallId, r.mark?.id ?? null])).toEqual([
      [open, marks.present.id],
      [unmarked, null],
      [excused, marks.excused.id],
    ]);
  });

  test("keeps an inactive Student's rate and Roll calls, and reads nothing for a Student account", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const titleId = await title();
    const present = await take(titleId, [[ada.id, marks.present.id]]);
    const absent = await take(titleId, [[ada.id, marks.absent.id]]);

    const account = await signIn(await fx.studentAccount(ada.id));
    expect(await report.forStudentPanel(account, ada.id)).toBeNull();

    await fx.db.from("students").update({ is_active: false }).eq("id", ada.id);
    const panel = await report.forStudentPanel(staff, ada.id);
    expect(panel?.rate).toEqual({ percent: 50, counted: 2 });
    expect(panel?.latest.map((r) => r.rollCallId)).toEqual([absent, present]);
  });
});
