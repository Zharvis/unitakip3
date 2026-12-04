// The attendance report through Attendance's data layer, against the local stack, signed in as
// staff: the counts over saved Roll calls, each filter, open Roll calls left out, retired mark
// columns and inactive Students. The stack is shared, so each test looks at Roll calls under its
// own titles, or at its own students only.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import * as groups from "@/lib/groups";
import * as lists from "@/modules/attendance/lists";
import * as report from "@/modules/attendance/report";
import { columns, type Period } from "@/modules/attendance/report-period";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;
let marks: Awaited<ReturnType<typeof fx.seededMarks>>;

const today = localDayKey(new Date());
const todayOnly: Period = { from: today, to: today };

beforeAll(async () => {
  staff = await signIn(await fx.staff());
  marks = await fx.seededMarks();
});

/** Takes a Roll call under `titleId`: each student with their mark (null for unmarked), saved unless `open`. */
async function take(titleId: number, marked: [studentId: number, markId: number | null][], { open = false } = {}) {
  const id = await rollCalls.start(staff, t, { titleId, scope: { kind: "selection" }, studentIds: marked.map(([s]) => s) });
  for (const [studentId, markId] of marked) if (markId !== null) await rollCalls.setMark(staff, id, studentId, markId);
  if (!open) await rollCalls.save(staff, id);
  return id;
}

const title = async () => (await fx.rollCallTitle("Report")).id;
const byStudent = (rows: report.ReportRow[]) => new Map(rows.map((r) => [r.studentId, r]));

describe("the report", () => {
  test("counts each student's saved Roll calls per mark and unmarked, and leaves open ones out", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const t = await title();
    await take(t, [[ada.id, marks.present.id], [ben.id, null]]);
    await take(t, [[ada.id, marks.present.id]]);
    await take(t, [[ada.id, marks.absent.id]]);
    await take(t, [[ada.id, marks.absent.id], [ben.id, marks.present.id]], { open: true });

    const rows = await report.read(staff, { period: todayOnly, titleId: t });

    expect(rows).toHaveLength(2);
    expect(byStudent(rows).get(ada.id)).toEqual({
      studentId: ada.id,
      firstName: "Ada",
      lastName: ada.last_name,
      isActive: true,
      groupId: null,
      rollCalls: 3,
      unmarked: 0,
      counts: { [marks.present.id]: 2, [marks.absent.id]: 1 },
    });
    expect(byStudent(rows).get(ben.id)).toMatchObject({ rollCalls: 1, unmarked: 1, counts: {} });
  });

  test("a student in no counted Roll call has no row", async () => {
    const [ada, ben] = await Promise.all([fx.student(), fx.student()]);
    const t = await title();
    await take(t, [[ada.id, marks.present.id]]);
    await take(t, [[ben.id, marks.present.id]], { open: true });

    const rows = await report.read(staff, { period: todayOnly, titleId: t });

    expect(rows.map((r) => r.studentId)).toEqual([ada.id]);
  });

  test("counts only Roll calls started in the period", async () => {
    const ada = await fx.student();
    const t = await title();
    await take(t, [[ada.id, marks.present.id]]);

    expect(await report.read(staff, { period: { from: "2020-01-01", to: "2020-01-31" }, titleId: t })).toEqual([]);
    expect(await report.read(staff, { period: { from: "2020-01-01", to: today }, titleId: t })).toHaveLength(1);
  });

  test("the title filter narrows to Roll calls under that title; without it every title counts", async () => {
    const ada = await fx.student();
    const [evening, morning] = await Promise.all([title(), title()]);
    await take(evening, [[ada.id, marks.present.id]]);
    await take(morning, [[ada.id, marks.absent.id]]);

    const evenings = await report.read(staff, { period: todayOnly, titleId: evening });
    const all = await report.read(staff, { period: todayOnly });

    expect(evenings).toEqual([expect.objectContaining({ studentId: ada.id, rollCalls: 1, counts: { [marks.present.id]: 1 } })]);
    expect(byStudent(all).get(ada.id)).toMatchObject({ rollCalls: 2, counts: { [marks.present.id]: 1, [marks.absent.id]: 1 } });
  });

  test("the Group or Club filter narrows to its Members now", async () => {
    const [ada, ben, cem] = await Promise.all([fx.student(), fx.student(), fx.student()]);
    const t = await title();
    await take(t, [[ada.id, marks.present.id], [ben.id, marks.present.id], [cem.id, marks.absent.id]]);
    const group = await fx.group("Report group", [ada.id]);
    const club = await fx.club("Report club", [ben.id, cem.id]);

    const ids = async (groupId: number) =>
      (await report.read(staff, { period: todayOnly, titleId: t, groupId })).map((r) => r.studentId).sort((a, b) => a - b);

    expect(await ids(group.id)).toEqual([ada.id]);
    expect(await ids(club.id)).toEqual([ben.id, cem.id].sort((a, b) => a - b));

    // Membership as it is now, not at the Roll call.
    await fx.db.from("group_members").delete().eq("group_id", club.id).eq("student_id", cem.id);
    expect(await ids(club.id)).toEqual([ben.id]);
  });

  test("returns each student's current Group id (ignoring Clubs), or null when ungrouped", async () => {
    const [inGroup, inGroupAndClub, clubOnly, ungrouped] = await Promise.all([
      fx.student(),
      fx.student(),
      fx.student(),
      fx.student(),
    ]);
    const group = await fx.group("Report section group", [inGroup.id, inGroupAndClub.id]);
    await fx.club("Report section club", [inGroupAndClub.id, clubOnly.id]);
    const t = await title();
    await take(t, [
      [inGroup.id, marks.present.id],
      [inGroupAndClub.id, marks.present.id],
      [clubOnly.id, marks.present.id],
      [ungrouped.id, marks.present.id],
    ]);

    const rows = byStudent(await report.read(staff, { period: todayOnly, titleId: t }));
    expect(rows.get(inGroup.id)?.groupId).toBe(group.id);
    expect(rows.get(inGroupAndClub.id)?.groupId).toBe(group.id);
    expect(rows.get(clubOnly.id)?.groupId).toBeNull();
    expect(rows.get(ungrouped.id)?.groupId).toBeNull();

    // Reflects current Group after moving.
    const otherGroup = await fx.group("Report other group");
    await groups.setGroup(staff, inGroup.id, otherGroup.id);
    const updated = byStudent(await report.read(staff, { period: todayOnly, titleId: t }));
    expect(updated.get(inGroup.id)?.groupId).toBe(otherGroup.id);
  });

  test("includes inactive Students, marked as such", async () => {
    const ada = await fx.student();
    const t = await title();
    await take(t, [[ada.id, marks.excused.id]]);
    await fx.db.from("students").update({ is_active: false }).eq("id", ada.id);

    const rows = await report.read(staff, { period: todayOnly, titleId: t });

    expect(rows).toEqual([expect.objectContaining({ studentId: ada.id, isActive: false, counts: { [marks.excused.id]: 1 } })]);
  });

  test("shows a retired mark's column only when it has a count in the range", async () => {
    const ada = await fx.student();
    const late = await fx.rollCallMark("Late");
    const [withLate, withoutLate] = await Promise.all([title(), title()]);
    await take(withLate, [[ada.id, late.id]]);
    await take(withoutLate, [[ada.id, marks.present.id]]);
    await fx.db.from("roll_call_marks").update({ retired_at: new Date().toISOString() }).eq("id", late.id);
    const all = await lists.marks(staff);

    const shown = async (titleId: number) => columns(all, await report.read(staff, { period: todayOnly, titleId })).map((m) => m.id);

    expect(await shown(withLate)).toContain(late.id);
    expect(await shown(withoutLate)).not.toContain(late.id);
    expect(await shown(withoutLate)).toEqual(expect.arrayContaining([marks.present.id, marks.absent.id, marks.excused.id]));
  });

  test("shows nothing to a Student account or a pending user", async () => {
    const ada = await fx.student();
    const t = await title();
    await take(t, [[ada.id, marks.present.id]]);

    for (const user of [await fx.studentAccount(ada.id), await fx.pendingUser()]) {
      expect(await report.read(await signIn(user), { period: todayOnly, titleId: t })).toEqual([]);
    }
  });
});
