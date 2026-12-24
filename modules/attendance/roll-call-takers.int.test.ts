// What a Roll call taker (docs/CONTEXT.md, "Roll call taker"; ADR 0008) sees and does in Attendance,
// through its data layer against the local stack, next to staff and a plain Student account:
// every Roll call dated today (facility-local) to read and work in, open or saved, Roll calls of
// their own to start, never a delete, an earlier day, a Block, the Location scope, the Report or a
// student's history. The tests share one Facility, so each looks only at the Roll calls and
// students it made.
import { beforeAll, describe, expect, test } from "vitest";
import { backdateRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { GENERATED_PUBLIC_ID } from "@/lib/supabase";
import { localDayKey } from "@/lib/time";
import * as lists from "@/modules/attendance/lists";
import * as report from "@/modules/attendance/report";
import * as rollCalls from "@/modules/attendance/roll-calls";
import * as workingOn from "@/modules/attendance/working-on";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const { t } = i18n;

let staff: UserClient;
let taker: UserClient;
let plain: UserClient;
let takerStudentId: number;
let takerId: string;

beforeAll(async () => {
  const [takerStudent, plainStudent] = await Promise.all([fx.student({ firstName: "Taker" }), fx.student({ firstName: "Plain" })]);
  takerStudentId = takerStudent.id;
  const takerAccount = await fx.rollCallTaker(takerStudent.id);
  takerId = takerAccount.id;
  [staff, taker, plain] = await Promise.all([fx.staff().then(signIn), signIn(takerAccount), fx.studentAccount(plainStudent.id).then(signIn)]);
});

/** Staff start a Roll call under a title of its own for `studentIds`; saved unless `open`. */
async function staffRollCall(studentIds: number[], { open = true } = {}) {
  const title = await fx.rollCallTitle("Taker test");
  const { id, publicId } = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds });
  if (!open) await rollCalls.save(staff, id);
  return { id, publicId, title };
}

/** Moves Roll calls to yesterday, past the triggers (a Roll call always starts now). */
const toYesterday = (...ids: number[]) =>
  backdateRollCalls(Object.fromEntries(ids.map((id) => [id, new Date(Date.now() - 24 * 3600_000).toISOString()])));

const overviewIds = async (client: UserClient) => {
  const ids: number[] = [];
  for (let page = 1; ; page++) {
    const { rollCalls: list, hasNext } = await rollCalls.overview(client, { page });
    ids.push(...list.map((rc) => rc.id));
    if (!hasNext) return ids;
  }
};

describe("a Roll call taker", () => {
  test("lists every Roll call dated today, open or saved, whoever took it, and none of an earlier day", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const open = await staffRollCall([ada.id]);
    const saved = await staffRollCall([ada.id], { open: false });
    const [oldOpen, oldSaved] = await Promise.all([staffRollCall([ada.id]), staffRollCall([ada.id], { open: false })]);
    toYesterday(oldOpen.id, oldSaved.id);

    const ids = await overviewIds(taker);

    expect(ids).toEqual(expect.arrayContaining([open.id, saved.id]));
    expect(ids).not.toContain(oldOpen.id);
    expect(ids).not.toContain(oldSaved.id);
    expect((await rollCalls.open(taker)).map((rc) => rc.id)).not.toContain(oldOpen.id);
  });

  test("sees who started each Roll call they list, staff or themselves", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const byStaff = await staffRollCall([ada.id]);
    const title = await fx.rollCallTitle("Taker started");
    const { id: byTaker } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    const name = async (id: string) => (await fx.db.from("profiles").select("full_name").eq("id", id).single()).data!.full_name;
    const staffId = (await staff.auth.getUser()).data.user!.id;

    const list = (await rollCalls.open(taker)).filter((rc) => rc.id === byStaff.id || rc.id === byTaker);

    expect(Object.fromEntries(list.map((rc) => [rc.id, rc.startedBy]))).toEqual({
      [byStaff.id]: await name(staffId),
      [byTaker]: await name(takerId),
    });
    // The Roll call's own header reads it too.
    expect((await rollCalls.read(taker, byStaff.id))?.startedBy).toBe(await name(staffId));
    expect((await rollCalls.readByPublicId(taker, byStaff.publicId))?.startedBy).toBe(await name(staffId));
  });

  test("sees who is Working on the Roll calls they list, and nothing of a Location's", async () => {
    const [ada, location] = await Promise.all([fx.student({ firstName: "Ada" }), fx.location("Taker working on place")]);
    const listedOne = await staffRollCall([ada.id]);
    const title = await fx.rollCallTitle("Taker working on hidden");
    const { id: located } = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "location", id: location.id }, studentIds: [ada.id] });
    await Promise.all([workingOn.record(staff, listedOne.id), workingOn.record(staff, located)]);
    const staffId = (await staff.auth.getUser()).data.user!.id;
    const staffName = (await fx.db.from("profiles").select("full_name").eq("id", staffId).single()).data!.full_name;

    const list = await rollCalls.open(taker);

    expect(list.find((rc) => rc.id === listedOne.id)?.workingOn).toEqual([{ userId: staffId, name: staffName }]);
    expect(list.map((rc) => rc.id)).not.toContain(located);
    expect(await workingOn.read(taker, [located])).toEqual(new Map());
    await Promise.all([rollCalls.save(staff, listedOne.id), rollCalls.save(staff, located)]);
  });

  test("reads an open Roll call's students, marks, notes and Groups, but never a Block", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const group = await fx.group("Taker group", [ada.id]);
    const { present } = await fx.seededMarks();
    const { id, publicId, title } = await staffRollCall([ada.id, ben.id, takerStudentId]);
    await rollCalls.setMark(staff, id, ada.id, present.id);
    await rollCalls.setNote(staff, id, ben.id, "late bus");

    const seen = await rollCalls.read(taker, id);

    expect(seen).toMatchObject({ id, publicId, title: title.name, status: "open" });
    const sortStudents = (rc: rollCalls.RollCall | null) =>
      rc && { ...rc, students: [...rc.students].sort((a, b) => a.studentId - b.studentId) };
    expect(sortStudents(await rollCalls.readByPublicId(taker, publicId))).toEqual(sortStudents(seen));
    const byId = new Map(seen!.students.map((s) => [s.studentId, s]));
    expect([...byId.keys()].sort((a, b) => a - b)).toEqual([ada.id, ben.id, takerStudentId].sort((a, b) => a - b));
    expect(byId.get(ada.id)).toMatchObject({ firstName: "Ada", lastName: ada.last_name, isActive: true, groupId: group.id, markId: present.id });
    expect(byId.get(ben.id)).toMatchObject({ firstName: "Ben", groupId: null, markId: null, note: "late bus" });
    expect(seen!.students.map((s) => s.block)).toEqual([null, null, null]);

    // Staff read the same Roll call with the Blocks the board gave at the start.
    const forStaff = await rollCalls.read(staff, id);
    expect(forStaff!.students.every((s) => s.block !== null)).toBe(true);
  });

  test("can't get a Block snapshot from the database directly either", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const { id } = await staffRollCall([ada.id]);

    const direct = await taker.from("roll_call_students").select("block_label, block_location_name").eq("roll_call_id", id);

    expect(direct.error).not.toBeNull();
    expect(direct.data ?? []).toEqual([]);
  });

  test("reads a Roll call staff saved today, with its marks", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const { present } = await fx.seededMarks();
    const { id, publicId, title } = await staffRollCall([ada.id]);
    await rollCalls.setMark(staff, id, ada.id, present.id);
    await rollCalls.save(staff, id);

    const seen = await rollCalls.read(taker, id);

    expect(seen).toMatchObject({ id, publicId, title: title.name, status: "saved", students: [{ studentId: ada.id, markId: present.id }] });
    expect(await rollCalls.readByPublicId(taker, publicId)).toEqual(seen);
  });

  test("doesn't read a Roll call dated before today, open or saved, even one they took", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Taker yesterday");
    const { id: own, publicId: ownPublicId } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.save(taker, own);
    const open = await staffRollCall([ada.id]);
    toYesterday(own, open.id);

    for (const [id, publicId] of [[own, ownPublicId], [open.id, open.publicId]] as const) {
      expect(await rollCalls.read(taker, id)).toBeNull();
      expect(await rollCalls.readByPublicId(taker, publicId)).toBeNull();
      expect((await taker.rpc("roll_call_roster", { p_roll_call_id: id })).data ?? []).toEqual([]);
    }
    expect(await rollCalls.read(staff, own)).toMatchObject({ id: own, status: "saved" });
  });

  test("reads the Roll call titles and marks, and the Groups and Clubs by name", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const [title, group, club] = await Promise.all([
      fx.rollCallTitle("Taker list"),
      fx.group("Taker list group", [ada.id]),
      fx.club("Taker list club", [ada.id]),
    ]);
    const { present } = await fx.seededMarks();

    expect((await lists.titles(taker)).map((x) => x.id)).toContain(title.id);
    expect((await lists.marks(taker)).map((x) => x.id)).toContain(present.id);
    const groups = await rollCalls.groups(taker);
    expect(groups).toEqual(
      expect.arrayContaining([
        { id: group.id, name: group.name, color: group.color, kind: "group", memberIds: [ada.id] },
        { id: club.id, name: club.name, color: club.color, kind: "club", memberIds: [ada.id] },
      ]),
    );
  });

  test("never gets the Report or a student's attendance history", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    await staffRollCall([ada.id, takerStudentId], { open: false });
    await staffRollCall([ada.id, takerStudentId]);
    const today = localDayKey(new Date());

    const empty = await report.read(taker, i18n, { from: today, to: today });
    expect(empty.rows).toEqual([]);
    expect(empty.sections).toEqual([]);
    expect(empty.overallAverage).toBeNull();
    expect(await report.ofStudent(taker, i18n, ada.id)).toBeNull();
  });
});

const sorted = (ids: readonly number[]) => [...ids].sort((a, b) => a - b);
const idsOf = (rc: rollCalls.RollCall | null) => sorted(rc!.students.map((s) => s.studentId));

describe("a Roll call taker taking Roll calls", () => {
  test("starts one under a title for every active Student, marks and notes (their own row too) and saves it", async () => {
    const [ada, gone] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Gone", isActive: false })]);
    const title = await fx.rollCallTitle("Taker start");
    const { present, absent } = await fx.seededMarks();

    const everyone = await rollCalls.scopeStudents(taker, { kind: "everyone" });
    expect(everyone).toEqual(expect.arrayContaining([ada.id, takerStudentId]));
    expect(everyone).not.toContain(gone.id);
    // The server reads the board for the Block snapshot with a client of its own.
    const { id, publicId } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "everyone" }, studentIds: everyone, blocksFrom: fx.db });
    expect(publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    await rollCalls.setMark(taker, id, takerStudentId, present.id);
    await rollCalls.setMark(taker, id, ada.id, absent.id);
    await rollCalls.setNote(taker, id, ada.id, "sick");
    await rollCalls.save(taker, id);

    const rc = await rollCalls.read(staff, id);
    expect(rc).toMatchObject({ status: "saved", titleId: title.id, scope: { kind: "everyone" } });
    expect(idsOf(rc)).toEqual(sorted(everyone));
    const byId = new Map(rc!.students.map((s) => [s.studentId, s]));
    expect(byId.get(takerStudentId)).toMatchObject({ markId: present.id, markedById: takerId });
    expect(byId.get(ada.id)).toMatchObject({ markId: absent.id, note: "sick", markedById: takerId });
    // Staff get the Blocks of a taker's Roll call like any other.
    expect(rc!.students.every((s) => s.block !== null)).toBe(true);
  });

  test("scopes one to a Group, a Club or a selection, from names and memberships only", async () => {
    const [ada, ben, cem, gone] = await Promise.all([
      fx.student({ firstName: "Ada" }),
      fx.student({ firstName: "Ben" }),
      fx.student({ firstName: "Cem" }),
      fx.student({ firstName: "Gone" }),
    ]);
    const [group, club, title] = await Promise.all([
      fx.group("Taker scope group", [ada.id, gone.id]),
      fx.club("Taker scope club", [ben.id, cem.id]),
      fx.rollCallTitle("Taker scope"),
    ]);
    await fx.db.from("students").update({ is_active: false }).eq("id", gone.id).throwOnError();

    expect(sorted(await rollCalls.scopeStudents(taker, { kind: "group", id: group.id }))).toEqual([ada.id]);
    expect(sorted(await rollCalls.scopeStudents(taker, { kind: "club", id: club.id }))).toEqual(sorted([ben.id, cem.id]));
    await expect(rollCalls.scopeStudents(taker, { kind: "club", id: group.id })).rejects.toThrow();
    const listed = await rollCalls.groups(taker);
    expect(sorted(listed.find((g) => g.id === club.id)?.memberIds ?? [])).toEqual(sorted([ben.id, cem.id]));
    const candidates = await rollCalls.activeStudents(taker);
    expect(candidates.find((c) => c.id === ada.id)).toEqual({ id: ada.id, firstName: "Ada", lastName: ada.last_name, groupId: group.id });
    expect(candidates.map((c) => c.id)).not.toContain(gone.id);

    const { id } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "group", id: group.id }, studentIds: [ada.id] });
    expect(await rollCalls.read(taker, id)).toMatchObject({ scope: { kind: "group", label: group.name } });
    await rollCalls.setStudents(taker, t, id, { scope: { kind: "club", id: club.id }, studentIds: [ben.id, cem.id] });
    expect(idsOf(await rollCalls.read(taker, id))).toEqual(sorted([ben.id, cem.id]));
    await rollCalls.setStudents(taker, t, id, { scope: { kind: "selection" }, studentIds: [cem.id, takerStudentId] });
    const rc = await rollCalls.read(staff, id);
    expect(rc!.scope).toEqual({ kind: "selection", label: null });
    expect(idsOf(rc)).toEqual(sorted([cem.id, takerStudentId]));
  });

  test("can't scope one to the students expected at a Location", async () => {
    const [ada, location, title] = await Promise.all([fx.student({ firstName: "Ada" }), fx.location("Taker place"), fx.rollCallTitle("Taker location")]);
    const scope = { kind: "location", id: location.id } as const;

    await expect(rollCalls.start(taker, t, { titleId: title.id, scope, studentIds: [ada.id] })).rejects.toThrow();
    const { id } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await expect(rollCalls.setStudents(taker, t, id, { scope, studentIds: [ada.id] })).rejects.toThrow();
    // Nor straight through the database.
    const rows = [{ student_id: ada.id }];
    const start = await taker.rpc("start_roll_call", { p_title_id: title.id, p_scope_kind: "location", p_scope_label: location.name, p_students: rows });
    const set = await taker.rpc("set_roll_call_students", { p_roll_call_id: id, p_scope_kind: "location", p_scope_label: location.name, p_students: rows });
    expect(start.error?.code).toBe("42501");
    expect(set.error?.code).toBe("42501");
    expect((await rollCalls.read(staff, id))!.scope.kind).toBe("selection");
  });

  test("works in an open Roll call staff started: marks, notes, adds, removes (and puts back), titles and saves it", async () => {
    const [ada, ben, cem] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" }), fx.student({ firstName: "Cem" })]);
    const { present } = await fx.seededMarks();
    const other = await fx.rollCallTitle("Taker retitle");
    const { id } = await staffRollCall([ada.id, ben.id]);

    await rollCalls.setMark(taker, id, ada.id, present.id);
    await rollCalls.setNote(taker, id, ben.id, "back at 9");
    await rollCalls.addStudents(taker, t, id, [cem.id, takerStudentId]);
    await rollCalls.removeStudent(taker, id, ben.id);
    await rollCalls.removeStudent(taker, id, ada.id);
    await rollCalls.restoreStudent(taker, t, id, { studentId: ada.id, markId: present.id, note: null, prefilled: false });
    await rollCalls.setTitle(taker, id, other.id);
    await rollCalls.save(taker, id);

    const rc = await rollCalls.read(staff, id);
    expect(rc).toMatchObject({ status: "saved", titleId: other.id });
    expect(idsOf(rc)).toEqual(sorted([ada.id, cem.id, takerStudentId]));
    expect(rc!.students.find((s) => s.studentId === ada.id)).toMatchObject({ markId: present.id, markedById: takerId });
    // Saved, it is still today's: they still read it.
    expect(await rollCalls.read(taker, id)).toMatchObject({ id, status: "saved" });
  });

  test("can't start one without a title, save a legacy untitled one until it is titled, or add an inactive Student", async () => {
    const [ada, gone] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Gone", isActive: false })]);
    const title = await fx.rollCallTitle("Taker legacy");
    await expect(
      rollCalls.start(taker, t, { titleId: null as unknown as number, scope: { kind: "selection" }, studentIds: [ada.id] }),
    ).rejects.toMatchObject({ key: "attendance.errors.pickTitle" });
    const { id } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await fx.db.from("roll_calls").update({ title_id: null }).eq("id", id); // started untitled before titles came first

    await expect(rollCalls.save(taker, id)).rejects.toMatchObject({ key: "attendance.errors.pickTitle" });
    await expect(rollCalls.addStudents(taker, t, id, [gone.id])).rejects.toMatchObject({ key: "attendance.errors.inactiveStudent" });
    expect(await rollCalls.read(taker, id)).toMatchObject({ status: "open" });
    await rollCalls.setTitle(taker, id, title.id);
    await rollCalls.save(taker, id);
    expect(await rollCalls.read(taker, id)).toMatchObject({ status: "saved", titleId: title.id });
    await rollCalls.remove(staff, id);
  });

  test("can't delete a Roll call, nor change the titles and marks", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const { id, title } = await staffRollCall([ada.id]);
    const { present } = await fx.seededMarks();

    await expect(rollCalls.remove(taker, id)).rejects.toThrow();
    const titleChange = await taker.from("roll_call_titles").update({ name: "Hijacked" }).eq("id", title.id).select("id");
    const markChange = await taker.from("roll_call_marks").update({ name: "Hijacked" }).eq("id", present.id).select("id");

    expect(await rollCalls.read(staff, id)).not.toBeNull();
    expect(titleChange.data ?? []).toEqual([]);
    expect(markChange.data ?? []).toEqual([]);
    expect((await lists.titles(staff)).find((x) => x.id === title.id)?.name).toBe(title.name);
  });

  test("reads no other student, Group or schedule table directly", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    await fx.group("Taker hidden group", [ada.id]);

    const [students, members, exceptions] = await Promise.all([
      taker.from("students").select("id").eq("id", ada.id),
      taker.from("group_members").select("student_id").eq("student_id", ada.id),
      taker.from("student_exceptions").select("id").eq("student_id", ada.id),
    ]);

    expect(students.data ?? []).toEqual([]);
    expect(members.data ?? []).toEqual([]);
    expect(exceptions.data ?? []).toEqual([]);
  });
});

describe("a Roll call taker after saving", () => {
  test("reads a Roll call they saved, with its marks", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const { present } = await fx.seededMarks();
    const title = await fx.rollCallTitle("Taker just saved");
    const { id, publicId } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.setMark(taker, id, ada.id, present.id);
    await rollCalls.save(taker, id);

    const seen = await rollCalls.read(taker, id);

    expect(seen).toMatchObject({ id, publicId, title: title.name, status: "saved", students: [{ studentId: ada.id, markId: present.id }] });
    expect(await rollCalls.readByPublicId(taker, publicId)).toEqual(seen);
  });

  test("reads a Roll call they started that staff saved", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Taker started, staff saved");
    const { id } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.save(staff, id);

    expect(await rollCalls.read(taker, id)).toMatchObject({ id, status: "saved", students: [{ studentId: ada.id }] });
  });

  test("lists and reads another taker's Roll call saved today", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Taker listed");
    const otherTaker = await fx.student({ firstName: "Other taker" }).then((s) => fx.rollCallTaker(s.id)).then(signIn);
    const { id: mine } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.save(taker, mine);
    const { id: theirs, publicId: theirsPublicId } = await rollCalls.start(otherTaker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.save(otherTaker, theirs);

    const ids = await overviewIds(taker);

    expect(ids).toEqual(expect.arrayContaining([mine, theirs]));
    expect(await rollCalls.read(taker, theirs)).toMatchObject({ id: theirs, status: "saved" });
    expect(await rollCalls.readByPublicId(taker, theirsPublicId)).toMatchObject({ id: theirs, status: "saved" });
  });

  test("copies a Roll call they saved into a new open one of their own under a title, with its marks", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const { present, absent } = await fx.seededMarks();
    const title = await fx.rollCallTitle("Taker copied");
    const { id: original } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
    await rollCalls.setMark(taker, original, ada.id, present.id);
    await rollCalls.setMark(taker, original, ben.id, absent.id);
    await rollCalls.save(taker, original);

    const copy = await rollCalls.copy(taker, t, original, { titleId: title.id });

    expect(copy.publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    const seen = await rollCalls.read(taker, copy.id);
    expect(seen).toMatchObject({ publicId: copy.publicId, status: "open", titleId: title.id });
    const byId = new Map(seen!.students.map((s) => [s.studentId, s]));
    expect(byId.get(ada.id)).toMatchObject({ markId: present.id, markedById: takerId });
    expect(byId.get(ben.id)).toMatchObject({ markId: absent.id, markedById: takerId });
    await rollCalls.save(taker, copy.id);
  });

  test("copies any Roll call saved today, staff's or another taker's", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const { present } = await fx.seededMarks();
    const title = await fx.rollCallTitle("Taker copies others'");
    const otherTaker = await fx.student({ firstName: "Other taker" }).then((s) => fx.rollCallTaker(s.id)).then(signIn);
    const { id: theirs } = await rollCalls.start(otherTaker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.setMark(otherTaker, theirs, ada.id, present.id);
    await rollCalls.save(otherTaker, theirs);
    const staffs = await staffRollCall([ada.id], { open: false });

    for (const source of [theirs, staffs.id]) {
      const copy = await rollCalls.copy(taker, t, source, { titleId: title.id });
      expect(await rollCalls.read(taker, copy.id)).toMatchObject({ status: "open", students: [{ studentId: ada.id }] });
      await rollCalls.remove(staff, copy.id);
    }
  });

  test("can't copy a Roll call they don't read: one of an earlier day, or a Location's", async () => {
    const [ada, location] = await Promise.all([fx.student({ firstName: "Ada" }), fx.location("Taker copy place")]);
    const title = await fx.rollCallTitle("Taker can't copy");
    const { id: old } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.save(taker, old);
    toYesterday(old);
    const { id: located } = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "location", id: location.id }, studentIds: [ada.id] });

    await expect(rollCalls.copy(taker, t, old, { titleId: title.id })).rejects.toThrow();
    await expect(rollCalls.copy(taker, t, located, { titleId: title.id })).rejects.toThrow();
    await expect(rollCalls.copy(plain, t, located, { titleId: title.id })).rejects.toThrow();
  });
});

describe("a Roll call taker correcting today's saved Roll calls", () => {
  test("saves reviewed corrections to marks and notes in one step, on staff's or their own", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const { present, absent } = await fx.seededMarks();
    const { id } = await staffRollCall([ada.id, ben.id]);
    await rollCalls.setMark(staff, id, ada.id, present.id);
    await rollCalls.save(staff, id);

    const result = await rollCalls.batchSetMarks(taker, [
      { rollCallId: id, studentId: ada.id, expectedMarkId: present.id, markId: absent.id },
      { rollCallId: id, studentId: ben.id, expectedMarkId: null, markId: present.id, note: { expected: null, value: "came late" } },
    ]);

    expect(result).toEqual({ ok: true });
    const byId = new Map((await rollCalls.read(staff, id))!.students.map((s) => [s.studentId, s]));
    expect(byId.get(ada.id)).toMatchObject({ markId: absent.id, markedById: takerId });
    expect(byId.get(ben.id)).toMatchObject({ markId: present.id, note: "came late", markedById: takerId });
  });

  test("a student someone else changed meanwhile stops the save, as for staff", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const { present, absent, excused } = await fx.seededMarks();
    const { id } = await staffRollCall([ada.id, ben.id], { open: false });
    // Staff correct Ada after the taker loaded the Roll call.
    expect(await rollCalls.batchSetMarks(staff, [{ rollCallId: id, studentId: ada.id, expectedMarkId: null, markId: excused.id }])).toEqual({ ok: true });

    const result = await rollCalls.batchSetMarks(taker, [
      { rollCallId: id, studentId: ada.id, expectedMarkId: null, markId: absent.id },
      { rollCallId: id, studentId: ben.id, expectedMarkId: null, markId: present.id },
    ]);

    expect(result).toEqual({ ok: false, conflicts: [{ rollCallId: id, studentId: ada.id }] });
    const byId = new Map((await rollCalls.read(staff, id))!.students.map((s) => [s.studentId, s]));
    expect(byId.get(ada.id)?.markId).toBe(excused.id);
    expect(byId.get(ben.id)?.markId).toBeNull();
  });

  test("retitles it, changes its students and moves it to an earlier day, after which it is gone from their list", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const other = await fx.rollCallTitle("Taker saved retitle");
    const { id } = await staffRollCall([ada.id], { open: false });
    const yesterday = localDayKey(new Date(Date.now() - 24 * 3600_000));
    const tomorrow = localDayKey(new Date(Date.now() + 24 * 3600_000));

    await rollCalls.setTitle(taker, id, other.id);
    await rollCalls.addStudents(taker, t, id, [ben.id]);
    await expect(rollCalls.setDate(taker, id, tomorrow)).rejects.toMatchObject({ key: "attendance.errors.futureDate" });
    await rollCalls.setDate(taker, id, yesterday);

    expect(await overviewIds(taker)).not.toContain(id);
    expect(await rollCalls.read(taker, id)).toBeNull();
    const rc = await rollCalls.read(staff, id);
    expect(rc).toMatchObject({ status: "saved", titleId: other.id });
    expect(localDayKey(new Date(rc!.startedAt))).toBe(yesterday);
    expect(idsOf(rc)).toEqual(sorted([ada.id, ben.id]));
  });

  test("no longer lists one staff move to an earlier day", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const { id } = await staffRollCall([ada.id], { open: false });
    expect(await overviewIds(taker)).toContain(id);

    await rollCalls.setDate(staff, id, localDayKey(new Date(Date.now() - 24 * 3600_000)));

    expect(await overviewIds(taker)).not.toContain(id);
    expect(await rollCalls.read(taker, id)).toBeNull();
  });
});

describe("a Roll call taker kept off what they may not change", () => {
  test("never reads or changes a Roll call scoped to a Location, even an open one staff started", async () => {
    const [ada, location] = await Promise.all([fx.student({ firstName: "Ada" }), fx.location("Taker hidden place")]);
    const { present } = await fx.seededMarks();
    const title = await fx.rollCallTitle("Taker location hidden");
    const { id, publicId } = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "location", id: location.id }, studentIds: [ada.id] });

    expect(await overviewIds(taker)).not.toContain(id);
    expect(await rollCalls.read(taker, id)).toBeNull();
    expect(await rollCalls.readByPublicId(taker, publicId)).toBeNull();
    expect((await taker.rpc("roll_call_roster", { p_roll_call_id: id })).data ?? []).toEqual([]);
    expect((await taker.from("roll_call_students").select("student_id").eq("roll_call_id", id)).data ?? []).toEqual([]);

    await expect(rollCalls.setMark(taker, id, ada.id, present.id)).rejects.toThrow();
    await expect(rollCalls.setStudents(taker, t, id, { scope: { kind: "selection" }, studentIds: [ada.id] })).rejects.toThrow();
    await expect(rollCalls.save(taker, id)).rejects.toThrow();
    const rc = await rollCalls.read(staff, id);
    expect(rc).toMatchObject({ status: "open", scope: { kind: "location", label: location.name } });
    expect(rc!.students[0]).toMatchObject({ studentId: ada.id, markId: null });
  });

  test("is warned of one scoped to a Location under the title they pick, learning only who started it and when", async () => {
    const [ada, location] = await Promise.all([fx.student({ firstName: "Ada" }), fx.location("Taker used place")]);
    const title = await fx.rollCallTitle("Taker used today");
    const located = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "location", id: location.id }, studentIds: [ada.id] });
    const { id: visible, publicId } = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    const staffId = (await staff.auth.getUser()).data.user!.id;
    const staffName = (await fx.db.from("profiles").select("full_name").eq("id", staffId).single()).data!.full_name;
    const { started_at } = (await fx.db.from("roll_calls").select("started_at").eq("id", located.id).single()).data!;

    const used = (await rollCalls.usedToday(taker)).filter((rc) => rc.titleId === title.id);

    expect(used).toEqual([
      { titleId: title.id, canOpen: false, startedBy: staffName, startedAt: started_at },
      expect.objectContaining({ canOpen: true, publicId, status: "open", startedBy: staffName }),
    ]);
    expect((await rollCalls.usedToday(taker, { except: visible })).filter((rc) => rc.titleId === title.id)).toHaveLength(1);
    expect(await rollCalls.usedToday(plain)).toEqual([]);
  });

  test("can't write a Block of their own, directly or through the start and the filter", async () => {
    const [ada, ben, cem] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" }), fx.student({ firstName: "Cem" })]);
    const forged = {
      block_label: "Forged",
      block_source: "exception",
      block_detail: "Forged detail",
      block_location_name: "Forged place",
      block_location_color: "#000000",
    };

    const start = await taker.rpc("start_roll_call", {
      p_title_id: null as unknown as number,
      p_scope_kind: "selection",
      p_scope_label: "",
      p_students: [{ student_id: ada.id, ...forged }],
    });
    expect(start.error).toBeNull();
    const id = start.data!;
    const set = await taker.rpc("set_roll_call_students", {
      p_roll_call_id: id,
      p_scope_kind: "selection",
      p_scope_label: "",
      p_students: [
        { student_id: ada.id, ...forged },
        { student_id: ben.id, ...forged },
      ],
    });
    expect(set.error).toBeNull();
    await taker.from("roll_call_students").insert({ roll_call_id: id, student_id: cem.id, ...forged });
    await taker.from("roll_call_students").update(forged).eq("roll_call_id", id);

    const rc = await rollCalls.read(staff, id);
    expect(idsOf(rc)).toEqual(sorted([ada.id, ben.id, cem.id]));
    expect(rc!.students.map((s) => s.block?.label ?? null)).not.toContain("Forged");
    await rollCalls.remove(staff, id);
  });

  test("still gets the board's Blocks stored for the rows they add, by the server", async () => {
    const [ada, ben, cem] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" }), fx.student({ firstName: "Cem" })]);
    const title = await fx.rollCallTitle("Taker blocks");
    const { id } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id], blocksFrom: fx.db });
    await rollCalls.setStudents(taker, t, id, { scope: { kind: "selection" }, studentIds: [ada.id, ben.id], blocksFrom: fx.db });
    await rollCalls.addStudents(taker, t, id, [cem.id], { blocksFrom: fx.db });

    const rc = await rollCalls.read(staff, id);
    expect(idsOf(rc)).toEqual(sorted([ada.id, ben.id, cem.id]));
    expect(rc!.students.every((s) => s.block !== null)).toBe(true);
    // The server's own path is out of the taker's reach.
    const direct = await taker.rpc("store_roll_call_blocks", { p_roll_call_id: id, p_students: [{ student_id: ada.id, block_label: "Forged", block_source: "exception" }] });
    expect(direct.error).not.toBeNull();
    await rollCalls.remove(staff, id);
  });

  test("can't change how an open Roll call's students were chosen with a plain update", async () => {
    const [ada, group] = await Promise.all([fx.student({ firstName: "Ada" }), fx.group("Taker scope kept", [])]);
    const { id } = await staffRollCall([ada.id]);

    const change = await taker.from("roll_calls").update({ scope_kind: "group", scope_label: group.name }).eq("id", id).select("id");
    const toLocation = await taker.from("roll_calls").update({ scope_kind: "location", scope_label: "Somewhere" }).eq("id", id).select("id");

    expect(change.data ?? []).toEqual([]);
    expect(toLocation.data ?? []).toEqual([]);
    expect((await rollCalls.read(staff, id))!.scope).toEqual({ kind: "selection", label: null });
  });

  test("can't start a Roll call with a plain insert", async () => {
    const insert = await taker
      .from("roll_calls")
      .insert({ scope_kind: "selection", public_id: GENERATED_PUBLIC_ID })
      .select("id");

    expect(insert.error).not.toBeNull();
  });

  test("can't change a Roll call dated before today, open or saved, staff's or their own", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const { present } = await fx.seededMarks();
    const other = await fx.rollCallTitle("Taker old retitle");
    const staffs = await staffRollCall([ada.id], { open: false });
    const staffsOpen = await staffRollCall([ada.id]);
    const title = await fx.rollCallTitle("Taker own old");
    const { id: own } = await rollCalls.start(taker, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.save(taker, own);
    toYesterday(staffs.id, staffsOpen.id, own);
    const today = localDayKey(new Date());

    for (const id of [staffs.id, staffsOpen.id, own]) {
      await expect(rollCalls.setMark(taker, id, ada.id, present.id)).rejects.toThrow();
      await expect(rollCalls.setNote(taker, id, ada.id, "changed")).rejects.toThrow();
      await expect(rollCalls.setTitle(taker, id, other.id)).rejects.toThrow();
      await expect(rollCalls.setDate(taker, id, today)).rejects.toThrow();
      await expect(rollCalls.addStudents(taker, t, id, [ben.id])).rejects.toThrow();
      await expect(rollCalls.removeStudent(taker, id, ada.id)).rejects.toThrow();
      await expect(rollCalls.setStudents(taker, t, id, { scope: { kind: "selection" }, studentIds: [ben.id] })).rejects.toThrow();
      await expect(rollCalls.save(taker, id)).rejects.toThrow();
      await expect(rollCalls.batchSetMarks(taker, [{ rollCallId: id, studentId: ada.id, expectedMarkId: null, markId: present.id }])).rejects.toThrow();
      // Nor straight through the database.
      const direct = await taker.from("roll_call_students").update({ mark_id: present.id }).eq("roll_call_id", id).select("student_id");
      expect(direct.data ?? []).toEqual([]);
      const moved = await taker.from("roll_calls").update({ started_at: new Date().toISOString() }).eq("id", id).select("id");
      expect(moved.data ?? []).toEqual([]);

      const rc = await rollCalls.read(staff, id);
      expect(rc).toMatchObject({ students: [{ studentId: ada.id, markId: null, note: null }] });
      expect(rc!.titleId).not.toBe(other.id);
      expect(localDayKey(new Date(rc!.startedAt))).not.toBe(today);
    }
  });

  test("can't correct a saved Roll call scoped to a Location, nor delete today's saved one", async () => {
    const [ada, location] = await Promise.all([fx.student({ firstName: "Ada" }), fx.location("Taker saved place")]);
    const { present } = await fx.seededMarks();
    const title = await fx.rollCallTitle("Taker saved location");
    const { id: located } = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "location", id: location.id }, studentIds: [ada.id] });
    await rollCalls.save(staff, located);
    const { id: saved } = await staffRollCall([ada.id], { open: false });

    expect(await overviewIds(taker)).not.toContain(located);
    expect(await rollCalls.read(taker, located)).toBeNull();
    await expect(rollCalls.batchSetMarks(taker, [{ rollCallId: located, studentId: ada.id, expectedMarkId: null, markId: present.id }])).rejects.toThrow();
    await expect(rollCalls.remove(taker, saved)).rejects.toThrow();
    expect((await rollCalls.read(staff, located))!.students[0].markId).toBeNull();
    expect(await rollCalls.read(staff, saved)).not.toBeNull();
  });

  test("asks whether a Student is active of nobody without taking Roll calls", async () => {
    const ada = await fx.student({ firstName: "Ada" });

    expect((await taker.rpc("student_is_active", { p_student_id: ada.id })).data).toBe(true);
    const asked = await plain.rpc("student_is_active", { p_student_id: ada.id });
    expect(asked.data ?? null).toBeNull();
  });
});

describe("a plain Student account", () => {
  test("sees no Roll call, title or Group list", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Plain");
    const { id } = await staffRollCall([ada.id]);
    const saved = await staffRollCall([ada.id], { open: false });

    expect(await overviewIds(plain)).not.toContain(id);
    expect(await overviewIds(plain)).not.toContain(saved.id);
    expect(await rollCalls.read(plain, id)).toBeNull();
    expect(await rollCalls.read(plain, saved.id)).toBeNull();
    await expect(rollCalls.batchSetMarks(plain, [{ rollCallId: saved.id, studentId: ada.id, expectedMarkId: null, markId: null }])).rejects.toThrow();
    expect((await lists.titles(plain)).map((x) => x.id)).not.toContain(title.id);
    expect(await rollCalls.groups(plain)).toEqual([]);
  });

  test("can't start, change or save a Roll call, or read the students to put in one", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const { present } = await fx.seededMarks();
    const { id, title } = await staffRollCall([ada.id]);

    await expect(rollCalls.start(plain, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] })).rejects.toThrow();
    await expect(rollCalls.setMark(plain, id, ada.id, present.id)).rejects.toThrow();
    await expect(rollCalls.addStudents(plain, t, id, [ada.id])).rejects.toThrow();
    await expect(rollCalls.save(plain, id)).rejects.toThrow();
    expect(await rollCalls.activeStudents(plain)).toEqual([]);
    expect(await rollCalls.read(staff, id)).toMatchObject({ status: "open", students: [{ studentId: ada.id, markId: null }] });
  });
});

describe("a taker who lost the grant", () => {
  test("sees nothing once it is withdrawn or their Student is inactive", async () => {
    const [withdrawnStudent, inactiveStudent, ada] = await Promise.all([
      fx.student({ firstName: "Withdrawn" }),
      fx.student({ firstName: "Inactive" }),
      fx.student({ firstName: "Ada" }),
    ]);
    const [withdrawnAccount, inactiveAccount] = await Promise.all([fx.rollCallTaker(withdrawnStudent.id), fx.rollCallTaker(inactiveStudent.id)]);
    const [withdrawn, inactive] = await Promise.all([signIn(withdrawnAccount), signIn(inactiveAccount)]);
    const { id } = await staffRollCall([ada.id]);
    expect(await rollCalls.read(withdrawn, id)).not.toBeNull();

    await fx.db.from("profiles").update({ roll_call_taker: false }).eq("id", withdrawnAccount.id).throwOnError();
    await fx.db.from("students").update({ is_active: false }).eq("id", inactiveStudent.id).throwOnError();

    for (const client of [withdrawn, inactive]) {
      expect(await overviewIds(client)).not.toContain(id);
      expect(await rollCalls.read(client, id)).toBeNull();
      expect(await rollCalls.groups(client)).toEqual([]);
    }
  });

  test("keeps their marks, and their open Roll call stays open for staff to finish", async () => {
    const [student, ada] = await Promise.all([fx.student({ firstName: "Leaving" }), fx.student({ firstName: "Ada" })]);
    const account = await fx.rollCallTaker(student.id);
    const leaving = await signIn(account);
    const title = await fx.rollCallTitle("Taker withdrawn");
    const { present } = await fx.seededMarks();
    const { id } = await rollCalls.start(leaving, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id, student.id] });
    await rollCalls.setMark(leaving, id, ada.id, present.id);

    await fx.db.from("profiles").update({ roll_call_taker: false }).eq("id", account.id).throwOnError();

    await expect(rollCalls.setMark(leaving, id, student.id, present.id)).rejects.toThrow();
    await expect(rollCalls.start(leaving, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] })).rejects.toThrow();
    const rc = await rollCalls.read(staff, id);
    expect(rc).toMatchObject({ status: "open" });
    expect(rc!.students.find((s) => s.studentId === ada.id)).toMatchObject({ markId: present.id, markedById: account.id });
    await rollCalls.save(staff, id);
    expect(await rollCalls.read(staff, id)).toMatchObject({ status: "saved" });
  });
});
