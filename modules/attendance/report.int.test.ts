// Attendance reporting through `modules/attendance/report.ts` against the local stack: both the
// facility Report (`report.read`) and one student's attendance history (`report.ofStudent`) —
// counts, Mark weights and ADR 0010 Report-vs-Student rate agreement, Group sections and averages,
// name vs rate sorting, retired mark columns, period clamping and Europe/Berlin DST bounds,
// inactive Students, Blocks and RLS isolation.
// The stack is shared, so each test looks at Roll calls under its own titles or its own students.
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { backdateRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as cyclesServer from "@/lib/cycles-server";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import * as groups from "@/lib/groups";
import * as lists from "@/modules/attendance/lists";
import * as report from "@/modules/attendance/report";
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
  const id = await rollCalls.start(staff, t, { titleId, scope: { kind: "selection" }, studentIds: marked.map(([s]) => s) });
  for (const [studentId, markId] of marked) if (markId !== null) await rollCalls.setMark(staff, id, studentId, markId);
  if (!open) await rollCalls.save(staff, id);
  return id;
}

const backdate = backdateRollCalls;

const title = async () => (await fx.rollCallTitle("Report")).id;
const byStudent = (rows: report.ReportRow[]) => new Map(rows.map((r) => [r.studentId, r]));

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
  test("counts saved Roll calls per mark and unmarked, leaves open ones out, and computes Attendance rates", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id], [ben.id, null]]);
    await take(titleId, [[ada.id, marks.present.id]]);
    await take(titleId, [[ada.id, marks.absent.id]]);
    await take(titleId, [[ada.id, marks.absent.id], [ben.id, marks.present.id]], { open: true });

    const res = await report.read(staff, i18n, { ...todayQuery, title: titleId });

    expect(res.rows).toHaveLength(2);
    expect(byStudent(res.rows).get(ada.id)).toEqual({
      studentId: ada.id,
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
    expect(res.matrix.rollCalls.map((rc) => rc.rate)).toEqual([100, 100, 0]);
    expect(res.matrix.days).toHaveLength(1);
    expect(Object.keys(res.matrix.cells[ada.id] ?? {})).toHaveLength(3);
    expect(Object.values(res.matrix.cells[ben.id] ?? {})).toEqual([null]);
  });

  test("a student in no saved Roll call has no row", async () => {
    const [ada, ben] = await Promise.all([fx.student(), fx.student()]);
    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id]]);
    await take(titleId, [[ben.id, marks.present.id]], { open: true });

    const res = await report.read(staff, i18n, { ...todayQuery, title: titleId });

    expect(res.rows.map((r) => r.studentId)).toEqual([ada.id]);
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
      sort: "rate",
    });
    expect(swapped.rows).toHaveLength(1);

    // Outside the period yields no rows.
    const outside = await report.read(staff, i18n, { from: "2020-01-01", to: "2020-01-31", title: titleId });
    expect(outside.rows).toEqual([]);
    expect(outside.overallAverage).toBeNull();
  });

  test("the title filter narrows to Roll calls under that title; without it every title counts", async () => {
    const ada = await fx.student();
    const [evening, morning] = await Promise.all([title(), title()]);
    await take(evening, [[ada.id, marks.present.id]]);
    await take(morning, [[ada.id, marks.absent.id]]);

    const evenings = await report.read(staff, i18n, { ...todayQuery, title: evening });
    const all = await report.read(staff, i18n, todayQuery);

    expect(evenings.rows).toEqual([
      expect.objectContaining({ studentId: ada.id, rollCalls: 1, counts: { [marks.present.id]: 1 }, rate: { percent: 100, counted: 1 } }),
    ]);
    expect(byStudent(all.rows).get(ada.id)).toMatchObject({
      rollCalls: 2,
      counts: { [marks.present.id]: 1, [marks.absent.id]: 1 },
      rate: { percent: 50, counted: 2 },
    });
  });

  test("the Group or Club filter narrows to its Members now", async () => {
    const [ada, ben, cem] = await Promise.all([fx.student(), fx.student(), fx.student()]);
    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id], [ben.id, marks.present.id], [cem.id, marks.absent.id]]);
    const group = await fx.group("Report group", [ada.id]);
    const club = await fx.club("Report club", [ben.id, cem.id]);

    const ids = async (groupId: number) =>
      (await report.read(staff, i18n, { ...todayQuery, title: titleId, group: groupId })).rows
        .map((r) => r.studentId)
        .sort((a, b) => a - b);

    expect(await ids(group.id)).toEqual([ada.id]);
    expect(await ids(club.id)).toEqual([ben.id, cem.id].sort((a, b) => a - b));

    // Membership as it is now, not at the Roll call.
    await fx.db.from("group_members").delete().eq("group_id", club.id).eq("student_id", cem.id);
    expect(await ids(club.id)).toEqual([ben.id]);
  });

  test("sections students by current Group (ignoring Clubs) with equal-weight section and overall averages", async () => {
    const [ada, ben, cem, dee] = await Promise.all([
      fx.student({ firstName: "Ada" }),
      fx.student({ firstName: "Ben" }),
      fx.student({ firstName: "Cem" }),
      fx.student({ firstName: "Dee" }),
    ]);
    const alpha = await fx.group("Alpha Section", [ada.id, ben.id]);
    const beta = await fx.group("Beta Section", [cem.id]);
    await fx.club("Section Club", [ben.id, dee.id]);
    const titleId = await title();

    // Ada: 3 present (100%, counted 3). Ben: 1 present + 1 absent (50%, counted 2).
    // Equal-weight Alpha average = (100 + 50) / 2 = 75 (not per-Roll-call 80).
    // Cem: unmarked (no rate, skipped by averages). Dee: 1 absent (0%, ungrouped).
    // Overall average = (100 + 50 + 0) / 3 = 50.
    await take(titleId, [[ada.id, marks.present.id], [ben.id, marks.present.id], [cem.id, null], [dee.id, marks.absent.id]]);
    await take(titleId, [[ada.id, marks.present.id], [ben.id, marks.absent.id]]);
    await take(titleId, [[ada.id, marks.present.id]]);

    const res = await report.read(staff, i18n, { ...todayQuery, title: titleId });

    expect(res.headed).toBe(true);
    expect(res.sections.map((s) => s.group?.id ?? null)).toEqual([alpha.id, beta.id, null]);
    expect(res.sections[0].average).toBe(75);
    expect(res.sections[1].average).toBeNull();
    expect(res.sections[2].average).toBe(0);
    expect(res.overallAverage).toBe(50);

    // Reflects current Group after moving.
    await groups.setGroup(staff, ada.id, beta.id);
    const moved = await report.read(staff, i18n, { ...todayQuery, title: titleId });
    expect(byStudent(moved.rows).get(ada.id)?.groupId).toBe(beta.id);
  });

  test("orders each section by name by default, or lowest unrounded rate first with ties by name and no-rate last", async () => {
    const [zoe, eli, bo, ada, cem] = await Promise.all([
      fx.student({ firstName: "Zoe" }),
      fx.student({ firstName: "Eli" }),
      fx.student({ firstName: "Bo" }),
      fx.student({ firstName: "Ada" }),
      fx.student({ firstName: "Cem" }),
    ]);
    const titleId = await title();
    // Cem: 0/1 = 0%. Bo & Eli: both 1/2 = 50% (tie -> Bo before Eli). Ada & Zoe: unmarked (no rate -> Ada before Zoe, last).
    await take(titleId, [
      [zoe.id, null],
      [eli.id, marks.present.id],
      [bo.id, marks.present.id],
      [ada.id, null],
      [cem.id, marks.absent.id],
    ]);
    await take(titleId, [[eli.id, marks.absent.id], [bo.id, marks.absent.id]]);

    const byName = await report.read(staff, i18n, { ...todayQuery, title: titleId });
    expect(byName.sections[0].students.map((s) => s.firstName)).toEqual(["Ada", "Bo", "Cem", "Eli", "Zoe"]);

    const byRate = await report.read(staff, i18n, { ...todayQuery, title: titleId, sort: "rate" });
    expect(byRate.sections[0].students.map((s) => s.firstName)).toEqual(["Cem", "Bo", "Eli", "Ada", "Zoe"]);
  });

  test("applies Mark weights, leaves Not counted marks out, treats 0% like absent, and shifts past rates on weight change (ADR 0010)", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const late = await fx.rollCallMark("Late");
    const home = await fx.rollCallMark("Home");
    const skip = await fx.rollCallMark("Skip");
    await lists.updateMark(admin, late.id, { ...late, weight: 75 });
    await lists.updateMark(admin, skip.id, { ...skip, weight: 0 });
    // `home` stays Not counted (null).

    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id]]);
    await take(titleId, [[ada.id, late.id]]);
    await take(titleId, [[ada.id, skip.id]]);
    await take(titleId, [[ada.id, home.id]]);

    // Counted: present (100) + late (75) + skip (0) = 175 / 3; home left out on both sides.
    const before = await report.read(staff, i18n, { ...todayQuery, title: titleId });
    expect(byStudent(before.rows).get(ada.id)?.rate).toEqual({ percent: 175 / 3, counted: 3 });

    // Changing Late's weight to 50% immediately shifts the past Roll call's rate (ADR 0010).
    await lists.updateMark(admin, late.id, { ...late, weight: 50 });
    const after = await report.read(staff, i18n, { ...todayQuery, title: titleId });
    expect(byStudent(after.rows).get(ada.id)?.rate).toEqual({ percent: 150 / 3, counted: 3 });
  });

  test("includes inactive Students, marked as such", async () => {
    const ada = await fx.student();
    const titleId = await title();
    await take(titleId, [[ada.id, marks.excused.id]]);
    await fx.db.from("students").update({ is_active: false }).eq("id", ada.id);

    const res = await report.read(staff, i18n, { ...todayQuery, title: titleId });

    expect(res.rows).toEqual([
      expect.objectContaining({ studentId: ada.id, isActive: false, counts: { [marks.excused.id]: 1 }, rate: null }),
    ]);
  });

  test("shows a retired mark's column only when it has a count in the range", async () => {
    const ada = await fx.student();
    const late = await fx.rollCallMark("Late");
    const [withLate, withoutLate] = await Promise.all([title(), title()]);
    await take(withLate, [[ada.id, late.id]]);
    await take(withoutLate, [[ada.id, marks.present.id]]);
    await fx.db.from("roll_call_marks").update({ retired_at: new Date().toISOString() }).eq("id", late.id);

    const cols = async (titleId: number) =>
      (await report.read(staff, i18n, { ...todayQuery, title: titleId })).columns.map((m) => m.id);

    expect(await cols(withLate)).toContain(late.id);
    expect(await cols(withoutLate)).not.toContain(late.id);
    expect(await cols(withoutLate)).toEqual(expect.arrayContaining([marks.present.id, marks.absent.id, marks.excused.id]));
  });

  test("shows an empty Report to a Student account or a pending user", async () => {
    const ada = await fx.student();
    const titleId = await title();
    await take(titleId, [[ada.id, marks.present.id]]);

    for (const user of [await fx.studentAccount(ada.id), await fx.pendingUser()]) {
      const res = await report.read(await signIn(user), i18n, { ...todayQuery, title: titleId });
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

describe("report.ofStudent", () => {
  const start = (titleId: number, studentIds: number[]) =>
    rollCalls.start(staff, t, { titleId, scope: { kind: "selection" }, studentIds });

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
    const untitled = await rollCalls.start(staff, t, { titleId: null, scope: { kind: "everyone" }, studentIds: [ada.id] });

    const retiredAt = new Date().toISOString();
    await fx.db.from("roll_call_titles").update({ retired_at: retiredAt }).eq("id", evening.id);
    await fx.db.from("roll_call_marks").update({ retired_at: retiredAt }).eq("id", late.id);

    const page = await report.ofStudent(staff, i18n, ada.id);

    expect(page?.student).toEqual({
      id: ada.id,
      firstName: "Ada",
      lastName: ada.last_name,
      name: `Ada ${ada.last_name}`,
      isActive: true,
    });
    expect(page?.rollCalls.map((r) => r.rollCallId)).toEqual([untitled, first]);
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

  test("its Attendance rate always matches the Report row for the same period, title and Mark weights (ADR 0010)", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const titleId = await title();
    const late = await fx.rollCallMark("Late");
    await lists.updateMark(admin, late.id, { ...late, weight: 75 });

    await take(titleId, [[ada.id, marks.present.id]]);
    await take(titleId, [[ada.id, marks.present.id]]);
    await take(titleId, [[ada.id, late.id]]);
    await take(titleId, [[ada.id, marks.absent.id]]);
    await take(titleId, [[ada.id, marks.excused.id]]); // Not counted
    await take(titleId, [[ada.id, null]]); // Unmarked
    await take(titleId, [[ada.id, marks.absent.id]], { open: true }); // Open: excluded from rate
    const outside = await take(titleId, [[ada.id, marks.absent.id]]);
    backdate({ [outside]: "2020-01-15T12:00:00Z" });

    const query = { from: "2026-01-01", to: "2099-12-31", title: titleId };
    const [studentPage, reportPage] = await Promise.all([
      report.ofStudent(staff, i18n, ada.id, query),
      report.read(staff, i18n, query),
    ]);
    const row = byStudent(reportPage.rows).get(ada.id);

    // (100 + 100 + 75 + 0) / 4 = 68.75, out of 4 counted marks.
    expect(studentPage?.rate).toEqual({ percent: 68.75, counted: 4 });
    expect(studentPage?.rate).toEqual(row?.rate);
    expect(studentPage?.levels).toEqual(reportPage.levels);

    // Changing the Mark weight updates both identically.
    await lists.updateMark(admin, late.id, { ...late, weight: 25 });
    const [studentAfter, reportAfter] = await Promise.all([
      report.ofStudent(staff, i18n, ada.id, query),
      report.read(staff, i18n, query),
    ]);
    expect(studentAfter?.rate).toEqual({ percent: 56.25, counted: 4 });
    expect(studentAfter?.rate).toEqual(byStudent(reportAfter.rows).get(ada.id)?.rate);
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

  test("defaults to the Cycle covering now and agrees identically with ofStudent", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const titleId = await title();
    await createCycle("2096-09-10", "2096-10-09");

    const beforeSep = await take(titleId, [[ada.id, marks.absent.id]]);
    const inSep = await take(titleId, [[ada.id, marks.present.id]]);
    const inOctCycle = await take(titleId, [[ada.id, marks.present.id]]);
    const afterCycleOct = await take(titleId, [[ada.id, marks.absent.id]]);
    backdate({
      [beforeSep]: "2096-09-05T12:00:00Z", // Sep 5 (in Sep month, before Cycle)
      [inSep]: "2096-09-15T12:00:00Z", // inside Cycle
      [inOctCycle]: "2096-10-05T12:00:00Z", // inside Cycle (in Oct)
      [afterCycleOct]: "2096-10-15T12:00:00Z", // Oct 15 (in Oct month, after Cycle)
    });

    const duringCycle = { now: new Date("2096-09-20T12:00:00Z") };
    const [panel, pageDefault, pageLinked] = await Promise.all([
      report.forStudentPanel(staff, ada.id, duringCycle),
      report.ofStudent(staff, i18n, ada.id, {}, duringCycle),
      report.ofStudent(staff, i18n, ada.id, { from: "2096-09-10", to: "2096-10-09" }),
    ]);

    expect(panel?.period).toEqual({ from: "2096-09-10", to: "2096-10-09" });
    expect(panel?.rate).toEqual({ percent: 100, counted: 2 });
    expect(panel?.period).toEqual(pageDefault?.filters.period);
    expect(panel?.rate).toEqual(pageDefault?.rate);
    expect(panel?.rate).toEqual(pageLinked?.rate);

    // On a gap day (no Cycle covers now), both fall back to the calendar month and agree.
    const gapDay = { now: new Date("2096-10-15T12:00:00Z") };
    const [gapPanel, gapPage] = await Promise.all([
      report.forStudentPanel(staff, ada.id, gapDay),
      report.ofStudent(staff, i18n, ada.id, {}, gapDay),
    ]);
    expect(gapPanel?.period).toEqual({ from: "2096-10-01", to: "2096-10-31" });
    expect(gapPanel?.rate).toEqual({ percent: 50, counted: 2 });
    expect(gapPanel?.period).toEqual(gapPage?.filters.period);
    expect(gapPanel?.rate).toEqual(gapPage?.rate);
  });
});
