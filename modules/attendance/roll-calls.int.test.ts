// Taking a Roll call through Attendance's data layer, against the local stack, signed in as staff:
// starting it for each scope, marking, notes, adding and removing students, saving, and the
// overview. The stack is shared, so tests look at their own Roll calls and students only.
import { beforeAll, describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { backdateRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey, shiftDayKey, zonedParts } from "@/lib/time";
import * as report from "@/modules/attendance/report";
import * as rollCalls from "@/modules/attendance/roll-calls";
import * as workingOn from "@/modules/attendance/working-on";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;
let colleague: UserClient;
let staffName: string;
let colleagueId: string;
let colleagueName: string;
let title: number;
let marks: Awaited<ReturnType<typeof fx.seededMarks>>;

beforeAll(async () => {
  const [user, other] = await Promise.all([fx.staff(), fx.staff()]);
  [staff, colleague] = await Promise.all([signIn(user), signIn(other)]);
  staffName = (await fx.db.from("profiles").select("full_name").eq("id", user.id).single()).data!.full_name;
  colleagueId = other.id;
  colleagueName = (await fx.db.from("profiles").select("full_name").eq("id", other.id).single()).data!.full_name;
  title = (await fx.rollCallTitle("Evening roll call")).id;
  marks = await fx.seededMarks();
});

/** The error key a call fails with. */
async function failure(call: Promise<unknown>) {
  const error = await call.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(UserError);
  return (error as UserError).key;
}

async function students(n: number) {
  return Promise.all(Array.from({ length: n }, (_, i) => fx.student({ firstName: `S${i}` })));
}

const studentIds = (rc: rollCalls.RollCall | null) => rc!.students.map((s) => s.studentId).sort((a, b) => a - b);
const sorted = (ids: number[]) => [...ids].sort((a, b) => a - b);

describe("starting a Roll call", () => {
  test("for everyone: every active Student is chosen, an inactive one isn't", async () => {
    const [ada, ben] = await students(2);
    const away = await fx.student({ firstName: "Away", isActive: false });

    const chosen = await rollCalls.scopeStudents(staff, { kind: "everyone" });

    expect(chosen).toEqual(expect.arrayContaining([ada.id, ben.id]));
    expect(chosen).not.toContain(away.id);
  });

  test("for a Group: its active members, and the Roll call records the Group's name", async () => {
    const [ada, ben] = await students(2);
    const away = await fx.student({ isActive: false });
    const group = await fx.group("Study hall", [ada.id, ben.id, away.id]);

    const chosen = await rollCalls.scopeStudents(staff, { kind: "group", id: group.id });
    const { id, publicId } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "group", id: group.id }, studentIds: chosen });
    const rc = await rollCalls.read(staff, id);

    expect(publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    expect(sorted(chosen)).toEqual(sorted([ada.id, ben.id]));
    expect(studentIds(rc)).toEqual(sorted([ada.id, ben.id]));
    expect(rc).toMatchObject({ id, publicId, status: "open", scope: { kind: "group", label: group.name }, startedBy: staffName });
    expect(await rollCalls.readByPublicId(staff, publicId)).toEqual(rc);
    expect(await rollCalls.readByPublicId(staff, publicId.toUpperCase())).toBeNull();
    expect(await rollCalls.readByPublicId(staff, String(id))).toBeNull();
    expect(await rollCalls.readByPublicId(staff, "i12345")).toBeNull();
    expect(await rollCalls.readByPublicId(staff, "000000")).toBeNull();
  });

  test("for a Club: its active members", async () => {
    const [ada, ben] = await students(2);
    const club = await fx.club("Chess", [ada.id]);

    const chosen = await rollCalls.scopeStudents(staff, { kind: "club", id: club.id });

    expect(chosen).toEqual([ada.id]);
    expect(chosen).not.toContain(ben.id);
    const group = await fx.group("Not a club");
    expect(await failure(rollCalls.scopeStudents(staff, { kind: "club", id: group.id }))).toBe("errors.invalidSelection");
  });

  test("for an adjusted selection: exactly the active students given, inactive ones left out", async () => {
    const [ada, ben] = await students(2);
    const away = await fx.student({ isActive: false });

    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id, away.id, ben.id, ada.id] });
    const rc = await rollCalls.read(staff, id);

    expect(studentIds(rc)).toEqual(sorted([ada.id, ben.id]));
    expect(rc!.scope).toEqual({ kind: "selection", label: null });
    expect(rc!.students.every((s) => s.markId === null && s.markedBy === null)).toBe(true);
  });

  test("an empty selection, or one of inactive Students only, can't be started", async () => {
    const away = await fx.student({ isActive: false });

    expect(await failure(rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [] }))).toBe("errors.pickStudents");
    expect(await failure(rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [away.id] }))).toBe(
      "errors.pickStudents",
    );
  });

  test("a title is required: starting without one is refused and creates nothing", async () => {
    const [ada] = await students(1);
    const before = await fx.db.from("roll_calls").select("id", { count: "exact", head: true });

    expect(
      // What a client that skips the title picker would send.
      await failure(rollCalls.start(staff, t, { titleId: null as unknown as number, scope: { kind: "selection" }, studentIds: [ada.id] })),
    ).toBe("attendance.errors.pickTitle");
    const after = await fx.db.from("roll_calls").select("id", { count: "exact", head: true });
    expect(after.count).toBe(before.count);
  });

  test("starting one leaves every other Roll call as it is, the starter's untouched ones included", async () => {
    const [ada] = await students(1);
    const { id: untouched } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id] });
    const { id: legacy } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id] });
    await fx.db.from("roll_calls").update({ title_id: null }).eq("id", legacy);

    await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id] });

    expect(await rollCalls.read(staff, untouched)).toMatchObject({ id: untouched, status: "open", titleId: title });
    expect(await rollCalls.read(staff, legacy)).toMatchObject({ id: legacy, status: "open", titleId: null });
  });

  test("a retired title can't be started", async () => {
    const [ada] = await students(1);
    const retired = await fx.rollCallTitle("Old check", { retired: true });

    expect(
      await failure(rollCalls.start(staff, t, { titleId: retired.id, scope: { kind: "selection" }, studentIds: [ada.id] })),
    ).toBe("errors.invalidSelection");
  });

  test("a Student account can't start one or read one", async () => {
    const [ada] = await students(1);
    const account = await signIn(await fx.studentAccount(ada.id));
    const { id, publicId } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id] });

    expect(await failure(rollCalls.start(account, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id] }))).toBe(
      "errors.forbidden",
    );
    expect(await rollCalls.read(account, id)).toBeNull();
    expect(await rollCalls.readByPublicId(account, publicId)).toBeNull();
  });

  test("reading a Roll call includes each student's current Group and ignores Clubs", async () => {
    const [inGroup, inGroupAndClub, clubOnly, ungrouped] = await students(4);
    const group = await fx.group("Study hall A", [inGroup.id, inGroupAndClub.id]);
    await fx.club("Chess", [inGroupAndClub.id, clubOnly.id]);

    const { id } = await rollCalls.start(staff, t, {
      titleId: title,
      scope: { kind: "selection" },
      studentIds: [inGroup.id, inGroupAndClub.id, clubOnly.id, ungrouped.id],
    });
    const rc = await rollCalls.read(staff, id);

    const groupById = new Map(rc!.students.map((s) => [s.studentId, s.groupId]));
    expect(groupById.get(inGroup.id)).toBe(group.id);
    expect(groupById.get(inGroupAndClub.id)).toBe(group.id);
    expect(groupById.get(clubOnly.id)).toBeNull();
    expect(groupById.get(ungrouped.id)).toBeNull();
  });

  test("activeStudents includes each active student's current Group and ignores Clubs", async () => {
    const [inGroup, inGroupAndClub, clubOnly, ungrouped] = await students(4);
    const group = await fx.group("Study hall B", [inGroup.id, inGroupAndClub.id]);
    await fx.club("Football", [inGroupAndClub.id, clubOnly.id]);

    const active = await rollCalls.activeStudents(staff);

    const groupById = new Map(active.map((s) => [s.id, s.groupId]));
    expect(groupById.get(inGroup.id)).toBe(group.id);
    expect(groupById.get(inGroupAndClub.id)).toBe(group.id);
    expect(groupById.get(clubOnly.id)).toBeNull();
    expect(groupById.get(ungrouped.id)).toBeNull();
  });
});

describe("taking a Roll call", () => {
  async function started() {
    const [ada, ben] = await students(2);
    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
    return { id, ada: ada.id, ben: ben.id };
  }
  const row = async (id: number, studentId: number) => (await rollCalls.read(staff, id))!.students.find((s) => s.studentId === studentId);

  test("a mark is stored per tap, with who marked it and when, and can be cleared", async () => {
    const { id, ada } = await started();

    await rollCalls.setMark(colleague, id, ada, marks.absent.id);
    const marked = await row(id, ada);
    expect(marked).toMatchObject({ markId: marks.absent.id, markedBy: expect.stringContaining("Test staff") });
    expect(marked!.markedAt).not.toBeNull();

    await rollCalls.setMark(staff, id, ada, marks.present.id);
    expect((await row(id, ada))!.markId).toBe(marks.present.id);

    await rollCalls.setMark(staff, id, ada, null);
    expect((await row(id, ada))!.markId).toBeNull();
  });

  test("a retired mark, or a student not in the Roll call, can't be marked", async () => {
    const { id, ada } = await started();
    const [other] = await students(1);
    const gone = await fx.rollCallMark("Gone", { retired: true });

    expect(await failure(rollCalls.setMark(staff, id, ada, gone.id))).toBe("errors.invalidSelection");
    expect(await failure(rollCalls.setMark(staff, id, other.id, marks.present.id))).toBe("errors.invalidSelection");
  });

  test("a note is stored trimmed, cleared when empty, and kept short", async () => {
    const { id, ben } = await started();

    await rollCalls.setNote(staff, id, ben, "  came back 21:40 ");
    expect((await row(id, ben))!.note).toBe("came back 21:40");

    await rollCalls.setNote(staff, id, ben, "   ");
    expect((await row(id, ben))!.note).toBeNull();

    expect(await failure(rollCalls.setNote(staff, id, ben, "x".repeat(201)))).toBe("attendance.errors.noteTooLong");
  });

  test("students are added (active ones only, each once) and removed while open", async () => {
    const { id, ada, ben } = await started();
    const [cem] = await students(1);
    const away = await fx.student({ isActive: false });

    await rollCalls.addStudents(staff, t, id, [cem.id, ada]);
    expect(studentIds(await rollCalls.read(staff, id))).toEqual(sorted([ada, ben, cem.id]));
    expect(await failure(rollCalls.addStudents(staff, t, id, [away.id]))).toBe("attendance.errors.inactiveStudent");

    await rollCalls.removeStudent(staff, id, ben);
    expect(studentIds(await rollCalls.read(staff, id))).toEqual(sorted([ada, cem.id]));
  });

  test("a removed student is put back with the mark and note they had, once", async () => {
    const { id, ada } = await started();
    await rollCalls.setMark(colleague, id, ada, marks.absent.id);
    await rollCalls.setNote(colleague, id, ada, "at the doctor");
    const before = (await row(id, ada))!;

    await rollCalls.removeStudent(staff, id, ada);
    const removed = { studentId: ada, markId: before.markId, note: before.note, prefilled: before.prefilled };
    await rollCalls.restoreStudent(staff, t, id, removed);
    // Twice (a second tap, or someone added them again meanwhile) changes nothing.
    await rollCalls.restoreStudent(staff, t, id, { ...removed, markId: null, note: null });

    expect(await row(id, ada)).toMatchObject({ markId: marks.absent.id, note: "at the doctor", prefilled: false });
  });

  test("saving finishes it, unmarked students and all", async () => {
    const { id, ada } = await started();
    await rollCalls.setMark(staff, id, ada, marks.present.id);

    await rollCalls.save(colleague, id);

    const rc = await rollCalls.read(staff, id);
    expect(rc).toMatchObject({ status: "saved" });
    expect(rc!.savedAt).not.toBeNull();
    expect(await failure(rollCalls.save(staff, id))).toBe("errors.invalidSelection");
  });

  test("a legacy untitled open Roll call needs a title to save, and takes an active one", async () => {
    const [ada] = await students(1);
    const retired = await fx.rollCallTitle("Retired for setTitle", { retired: true });
    const chosen = await fx.rollCallTitle("Picked later");

    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "everyone" }, studentIds: [ada.id] });
    // Started untitled before titles came first.
    await fx.db.from("roll_calls").update({ title_id: null }).eq("id", id);
    const untitled = await rollCalls.read(staff, id);
    expect(untitled).toMatchObject({ id, titleId: null, title: null, status: "open", scope: { kind: "everyone", label: null } });

    expect(await failure(rollCalls.save(staff, id))).toBe("attendance.errors.pickTitle");
    expect(await failure(rollCalls.setTitle(staff, id, retired.id))).toBe("errors.invalidSelection");

    await rollCalls.setTitle(colleague, id, chosen.id);
    expect(await rollCalls.read(staff, id)).toMatchObject({ titleId: chosen.id, title: chosen.name });

    await rollCalls.save(staff, id);
    expect(await rollCalls.read(staff, id)).toMatchObject({ status: "saved", titleId: chosen.id, title: chosen.name });
  });

  test("limiting students updates scope and roster while keeping existing marks and notes", async () => {
    const [ada, ben, cem] = await students(3);
    const away = await fx.student({ isActive: false });
    const group = await fx.group("Evening floor", [ada.id, cem.id]);

    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "everyone" }, studentIds: [ada.id, ben.id] });
    await rollCalls.setMark(staff, id, ada.id, marks.present.id);
    await rollCalls.setNote(staff, id, ada.id, "in room");
    await rollCalls.setMark(staff, id, ben.id, marks.absent.id);

    await rollCalls.setStudents(staff, t, id, {
      scope: { kind: "group", id: group.id },
      studentIds: [ada.id, cem.id, away.id],
    });

    const rc = await rollCalls.read(staff, id);
    expect(rc!.scope).toEqual({ kind: "group", label: group.name });
    expect(studentIds(rc)).toEqual(sorted([ada.id, cem.id]));
    expect(rc!.students.find((s) => s.studentId === ada.id)).toMatchObject({
      markId: marks.present.id,
      note: "in room",
    });
    expect(rc!.students.find((s) => s.studentId === cem.id)).toMatchObject({
      markId: null,
      note: null,
    });
    expect(rc!.students.find((s) => s.studentId === cem.id)!.block).not.toBeNull();

    expect(await failure(rollCalls.setStudents(staff, t, id, { scope: { kind: "selection" }, studentIds: [] }))).toBe("errors.pickStudents");
    expect(await failure(rollCalls.setStudents(staff, t, id, { scope: { kind: "selection" }, studentIds: [away.id] }))).toBe(
      "errors.pickStudents",
    );
  });
});

describe("correcting a saved Roll call", () => {
  async function saved() {
    const [ada, ben] = await students(2);
    const own = await fx.rollCallTitle("Correction");
    const { id } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
    await rollCalls.setMark(staff, id, ada.id, marks.present.id);
    await rollCalls.save(staff, id);
    return { id, title: own.name, ada: ada.id, ben: ben.id };
  }

  test("any staff member changes marks, notes and the student list", async () => {
    const { id, ada, ben } = await saved();
    const [cem] = await students(1);

    await rollCalls.setMark(colleague, id, ada, marks.excused.id);
    await rollCalls.setNote(colleague, id, ben, "picked up early");
    await rollCalls.addStudents(colleague, t, id, [cem.id]);
    await rollCalls.removeStudent(colleague, id, ben);

    const rc = await rollCalls.read(staff, id);
    expect(rc!.status).toBe("saved");
    expect(studentIds(rc)).toEqual(sorted([ada, cem.id]));
    expect(rc!.students.find((s) => s.studentId === ada)!.markId).toBe(marks.excused.id);
  });

  test("deleting one removes it and its rows", async () => {
    const { id } = await saved();

    await rollCalls.remove(colleague, id);

    expect(await rollCalls.read(staff, id)).toBeNull();
    const { data: rows } = await fx.db.from("roll_call_students").select("id").eq("roll_call_id", id);
    expect(rows).toEqual([]);
  });

  test("an open one can be deleted too; one that isn't there, or a Student account's try, fails", async () => {
    const [ada] = await students(1);
    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id] });
    const account = await signIn(await fx.studentAccount(ada.id));

    expect(await failure(rollCalls.remove(account, id))).toBe("errors.invalidSelection");
    await rollCalls.remove(staff, id);
    expect(await rollCalls.read(staff, id)).toBeNull();
    expect(await failure(rollCalls.remove(staff, id))).toBe("errors.invalidSelection");
  });
});

describe("copying a Roll call", () => {
  test("opens a new Roll call under the title picked for it, for the same students, with their marks and nothing else", async () => {
    const [ada, ben, cem] = await students(3);
    const group = await fx.group("Copy group", [ada.id, ben.id, cem.id]);
    const original = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "group", id: group.id }, studentIds: [ada.id, ben.id, cem.id] });
    await rollCalls.setMark(staff, original.id, ada.id, marks.present.id);
    await rollCalls.setMark(staff, original.id, ben.id, marks.absent.id);
    await rollCalls.setNote(staff, original.id, ben.id, "late bus");
    await rollCalls.save(staff, original.id);

    const next = await fx.rollCallTitle("Copy next");

    expect(await failure(rollCalls.copy(staff, t, original.id, { titleId: null as unknown as number }))).toBe("attendance.errors.pickTitle");
    const copy = await rollCalls.copy(staff, t, original.id, { titleId: next.id });

    expect(copy.id).not.toBe(original.id);
    expect(copy.publicId).not.toBe(original.publicId);
    expect(copy.publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    const read = await rollCalls.read(staff, copy.id);
    expect(read).toMatchObject({ publicId: copy.publicId, status: "open", titleId: next.id, scope: { kind: "group", label: group.name } });
    const byId = new Map(read!.students.map((s) => [s.studentId, s]));
    expect(studentIds(read)).toEqual(sorted([ada.id, ben.id, cem.id]));
    expect(byId.get(ada.id)).toMatchObject({ studentPublicId: ada.public_id, markId: marks.present.id, note: null, prefilled: false });
    expect(byId.get(ben.id)).toMatchObject({ markId: marks.absent.id, note: null });
    expect(byId.get(cem.id)).toMatchObject({ markId: null });
    expect(await rollCalls.read(staff, original.id)).toMatchObject({ status: "saved", titleId: title });
  });

  test("leaves out a student no longer active, and a mark since retired; one that isn't there can't be copied", async () => {
    const [ada, ben, cem] = await students(3);
    const late = await fx.rollCallMark("Copy late");
    const { id: original } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id, ben.id, cem.id] });
    await rollCalls.setMark(staff, original, ada.id, late.id);
    await rollCalls.setMark(staff, original, ben.id, marks.present.id);
    await rollCalls.save(staff, original);
    await fx.db.from("roll_call_marks").update({ retired_at: new Date().toISOString() }).eq("id", late.id);
    await fx.db.from("students").update({ is_active: false }).eq("id", cem.id);

    const read = await rollCalls.read(staff, (await rollCalls.copy(staff, t, original, { titleId: title })).id);

    expect(studentIds(read)).toEqual(sorted([ada.id, ben.id]));
    expect(read!.students.find((s) => s.studentId === ada.id)).toMatchObject({ markId: null });
    expect(read!.students.find((s) => s.studentId === ben.id)).toMatchObject({ markId: marks.present.id });
    expect(await failure(rollCalls.copy(staff, t, 2 ** 31 - 1, { titleId: title }))).toBe("errors.invalidSelection");
    const retired = await fx.rollCallTitle("Copy retired", { retired: true });
    expect(await failure(rollCalls.copy(staff, t, original, { titleId: retired.id }))).toBe("errors.invalidSelection");
  });
});

describe("Used today", () => {
  test("lists today's Roll calls under each title, open or saved, marked or not, with who started each and when", async () => {
    const [ada] = await students(1);
    const evening = await fx.rollCallTitle("Used today evening");
    const start = (client: UserClient, titleId: number) =>
      rollCalls.start(client, t, { titleId, scope: { kind: "selection" }, studentIds: [ada.id] });
    const saved = await start(colleague, evening.id);
    await rollCalls.setMark(colleague, saved.id, ada.id, marks.present.id);
    await rollCalls.save(colleague, saved.id);
    const unmarked = await start(staff, evening.id);
    const yesterday = await start(staff, evening.id);
    backdateRollCalls({ [yesterday.id]: new Date(Date.now() - 24 * 3600_000).toISOString() });
    const colleagueName = (await fx.db.from("profiles").select("full_name").eq("id", (await colleague.auth.getUser()).data.user!.id).single()).data!
      .full_name;
    const startedAt = async (id: number) => (await rollCalls.read(staff, id))!.startedAt;

    const used = (await rollCalls.usedToday(staff)).filter((rc) => rc.titleId === evening.id);

    expect(used).toEqual([
      { titleId: evening.id, canOpen: true, publicId: saved.publicId, status: "saved", startedBy: colleagueName, startedAt: await startedAt(saved.id) },
      { titleId: evening.id, canOpen: true, publicId: unmarked.publicId, status: "open", startedBy: staffName, startedAt: await startedAt(unmarked.id) },
    ]);
  });

  test("leaves out the Roll call whose title is being switched", async () => {
    const [ada] = await students(1);
    const night = await fx.rollCallTitle("Used today night");
    const other = await rollCalls.start(staff, t, { titleId: night.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    const current = await rollCalls.start(staff, t, { titleId: night.id, scope: { kind: "selection" }, studentIds: [ada.id] });

    const used = (await rollCalls.usedToday(staff, { except: current.id })).filter((rc) => rc.titleId === night.id);

    expect(used.map((rc) => rc.canOpen && rc.publicId)).toEqual([other.publicId]);
  });
});

describe("the overview", () => {
  test("lists open Roll calls first, then saved ones newest first, with the counts per mark and unmarked", async () => {
    const [ada, ben, cem] = await students(3);
    const own = await fx.rollCallTitle("Overview");
    const start = async () => (await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id, ben.id, cem.id] })).id;
    const older = await start();
    const newer = await start();
    const open = await start();
    await rollCalls.setMark(staff, older, ada.id, marks.absent.id);
    await rollCalls.setMark(staff, older, ben.id, marks.absent.id);
    await rollCalls.setMark(staff, older, cem.id, marks.present.id);
    await rollCalls.save(staff, older);
    await rollCalls.save(staff, newer);

    const list = (await rollCalls.overview(staff, { titleId: own.id })).rollCalls;

    expect(list.map((r) => r.id)).toEqual([open, newer, older]);
    expect(list[0]).toMatchObject({ publicId: expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{6}$/), status: "open", title: own.name, startedBy: staffName, total: 3, unmarked: 3, counts: {} });
    expect(list[2]).toMatchObject({ status: "saved", total: 3, unmarked: 0, counts: { [marks.absent.id]: 2, [marks.present.id]: 1 } });
  });

  test("names the others Working on each Roll call, never the viewer, and nobody where nobody is", async () => {
    const [ada] = await students(1);
    const own = await fx.rollCallTitle("Working on list");
    const start = async () => (await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id] })).id;
    const [busy, quiet] = [await start(), await start()];
    await workingOn.record(colleague, busy);
    await workingOn.record(staff, busy);

    const listed = async (summaries: rollCalls.Summary[]) =>
      Object.fromEntries(summaries.filter((r) => r.id === busy || r.id === quiet).map((r) => [r.id, r.workingOn]));

    const expected = { [busy]: [{ userId: colleagueId, name: colleagueName }], [quiet]: [] };
    expect(await listed((await rollCalls.overview(staff, { titleId: own.id })).rollCalls)).toEqual(expected);
    expect(await listed(await rollCalls.open(staff))).toEqual(expected);
    // Saved, so other files' counts of open Roll calls on the shared stack don't name anyone.
    await Promise.all([rollCalls.save(staff, busy), rollCalls.save(staff, quiet)]);
  });

  test("shows who took each Roll call; one whose starter was deleted still shows, with no name", async () => {
    const [ada] = await students(1);
    const own = await fx.rollCallTitle("Taken by");
    // Made by hand rather than with fx.staff(), which would try to delete it again on cleanup.
    const email = `int-${randomUUID()}@example.test`;
    const password = randomUUID();
    const { data } = await fx.db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Gone Starter" } });
    const gone = data.user!;
    const { data: fac } = await fx.db.from("facilities").select("id").order("id").limit(1).single();
    await fx.db.from("profiles").update({ role: "staff", facility_id: fac!.id }).eq("id", gone.id).throwOnError();
    const leaver = await signIn({ id: gone.id, email, password });
    const { id: kept } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    const { id: orphan } = await rollCalls.start(leaver, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.setMark(leaver, orphan, ada.id, marks.present.id);
    await rollCalls.save(leaver, orphan);

    const before = (await rollCalls.overview(staff, { titleId: own.id })).rollCalls;
    expect(before.find((r) => r.id === orphan)?.startedBy).toBe("Gone Starter");
    expect(before.find((r) => r.id === kept)?.startedBy).toBe(staffName);

    expect((await fx.db.auth.admin.deleteUser(gone.id)).error).toBeNull();

    const after = (await rollCalls.overview(staff, { titleId: own.id })).rollCalls;
    expect(after.map((r) => r.id).sort()).toEqual([kept, orphan].sort());
    expect(after.find((r) => r.id === orphan)?.startedBy).toBeNull();
    const rc = await rollCalls.read(staff, orphan);
    expect(rc).toMatchObject({ status: "saved", startedBy: null });
    expect(rc?.students).toEqual([expect.objectContaining({ studentId: ada.id, markId: marks.present.id, markedBy: null })]);
  });
});

describe("batchSetMarks", () => {
  const i18n = createI18n(localeSettings("en"), en);

  test("updates multiple saved Roll calls atomically, preserves notes, clears prefilled, and updates report.read()", async () => {
    const [ada, ben, cem] = await students(3);
    const own = await fx.rollCallTitle("Batch edit");
    const loc = await fx.location("Home");
    const prefillMark = await fx.rollCallMark("Ev");
    await fx.db.from("roll_call_mark_locations").insert({ mark_id: prefillMark.id, location_id: loc.id }).throwOnError();
    const startsAt = new Date(Date.now() - 3600_000).toISOString();
    const endsAt = new Date(Date.now() + 3600_000).toISOString();
    await fx.exception(ada.id, { startsAt, endsAt, locationId: loc.id, title: "Home" });

    // rc1: Ada gets Prefilled mark + note; Ben gets absent; Cem gets retired mark later.
    const retired = await fx.rollCallMark("Old batch");
    const { id: rc1 } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id, ben.id, cem.id] });
    expect((await rollCalls.read(staff, rc1))!.students.find((s) => s.studentId === ada.id)).toMatchObject({
      markId: prefillMark.id,
      prefilled: true,
    });
    await rollCalls.setNote(staff, rc1, ada.id, "excused by parent");
    await rollCalls.setMark(staff, rc1, ben.id, marks.absent.id);
    await rollCalls.setMark(staff, rc1, cem.id, retired.id);
    await rollCalls.save(staff, rc1);
    await fx.db.from("student_exceptions").delete().eq("student_id", ada.id).throwOnError();

    // rc2: Ada unmarked, Ben present (we will send a no-op for Ben).
    const { id: rc2 } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
    await rollCalls.setMark(staff, rc2, ben.id, marks.present.id);
    await rollCalls.save(staff, rc2);

    // Retire the old mark and deactivate Ben after the Roll calls were saved.
    await fx.db.from("roll_call_marks").update({ retired_at: new Date().toISOString() }).eq("id", retired.id).throwOnError();
    await fx.db.from("students").update({ is_active: false }).eq("id", ben.id).throwOnError();

    const result = await rollCalls.batchSetMarks(colleague, [
      { rollCallId: rc1, studentId: ada.id, expectedMarkId: prefillMark.id, markId: marks.present.id },
      { rollCallId: rc1, studentId: ben.id, expectedMarkId: marks.absent.id, markId: marks.present.id },
      { rollCallId: rc1, studentId: cem.id, expectedMarkId: retired.id, markId: null },
      { rollCallId: rc2, studentId: ada.id, expectedMarkId: null, markId: marks.absent.id },
      { rollCallId: rc2, studentId: ben.id, expectedMarkId: marks.present.id, markId: marks.present.id }, // no-op
    ]);

    expect(result).toEqual({ ok: true });

    // Verify through report.read() (published Report read interface).
    // The facility's day, not UTC's: the two differ around midnight, and the Report reads by the facility's.
    const today = localDayKey(new Date());
    const rep = await report.read(staff, i18n, { from: today, to: today, title: own.id });
    expect(rep.matrix.cells[ada.id]).toEqual({ [rc1]: marks.present.id, [rc2]: marks.absent.id });
    expect(rep.matrix.cells[ben.id]).toEqual({ [rc1]: marks.present.id, [rc2]: marks.present.id });
    expect(rep.matrix.cells[cem.id]).toEqual({ [rc1]: null });

    // Verify note preservation, prefilled clearing, markedBy, and no-op untouched via rollCalls.read().
    const [read1, read2] = await Promise.all([rollCalls.read(staff, rc1), rollCalls.read(staff, rc2)]);
    const ada1 = read1!.students.find((s) => s.studentId === ada.id)!;
    expect(ada1).toMatchObject({
      markId: marks.present.id,
      prefilled: false,
      note: "excused by parent",
      markedBy: expect.stringContaining("Test staff"),
    });
    const ben2 = read2!.students.find((s) => s.studentId === ben.id)!;
    expect(ben2.markId).toBe(marks.present.id);
  });

  test("rejects retired marks, open Roll calls, missing rows, and empty/duplicate payloads atomically", async () => {
    const [ada, ben] = await students(2);
    const own = await fx.rollCallTitle("Batch rejections");
    const retired = await fx.rollCallMark("Retired target");
    await fx.db.from("roll_call_marks").update({ retired_at: new Date().toISOString() }).eq("id", retired.id).throwOnError();

    const { id: savedId } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.setMark(staff, savedId, ada.id, marks.present.id);
    await rollCalls.save(staff, savedId);

    const { id: openId } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id] });

    // Empty, invalid expectedMarkId & duplicate payloads fail before RPC.
    expect(await failure(rollCalls.batchSetMarks(staff, []))).toBe("errors.invalidSelection");
    expect(
      await failure(
        rollCalls.batchSetMarks(staff, [
          { rollCallId: savedId, studentId: ada.id, expectedMarkId: undefined as unknown as null, markId: marks.absent.id },
        ]),
      ),
    ).toBe("errors.invalidSelection");
    expect(
      await failure(
        rollCalls.batchSetMarks(staff, [
          { rollCallId: savedId, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.absent.id },
          { rollCallId: savedId, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.excused.id },
        ]),
      ),
    ).toBe("errors.invalidSelection");

    // Build a second student in savedId for multi-row atomicity verification.
    const { id: savedMulti } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
    await rollCalls.setMark(staff, savedMulti, ada.id, marks.present.id);
    await rollCalls.save(staff, savedMulti);

    const atomicFailures: { label: string; edits: rollCalls.BatchMarkEdit[] }[] = [
      {
        label: "retired mark",
        edits: [
          { rollCallId: savedMulti, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.absent.id },
          { rollCallId: savedMulti, studentId: ben.id, expectedMarkId: null, markId: retired.id },
        ],
      },
      {
        label: "open roll call",
        edits: [
          { rollCallId: savedMulti, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.absent.id },
          { rollCallId: openId, studentId: ada.id, expectedMarkId: null, markId: marks.present.id },
        ],
      },
      {
        label: "missing student row",
        edits: [
          { rollCallId: savedMulti, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.absent.id },
          { rollCallId: savedId, studentId: ben.id, expectedMarkId: null, markId: marks.present.id },
        ],
      },
    ];

    for (const c of atomicFailures) {
      expect(await failure(rollCalls.batchSetMarks(staff, c.edits))).toBe("errors.invalidSelection");
      const checkRc = await rollCalls.read(staff, savedMulti);
      expect(checkRc!.students.find((s) => s.studentId === ada.id)!.markId).toBe(marks.present.id);
    }
  });

  test("aborts atomically on concurrent modification and returns exact conflicts", async () => {
    const [ada, ben] = await students(2);
    const own = await fx.rollCallTitle("Batch conflicts");

    const { id: rc1 } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
    await rollCalls.setMark(staff, rc1, ada.id, marks.present.id);
    await rollCalls.setMark(staff, rc1, ben.id, marks.absent.id);
    await rollCalls.save(staff, rc1);

    const { id: rc2 } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
    await rollCalls.setMark(staff, rc2, ben.id, marks.present.id);
    await rollCalls.save(staff, rc2);

    // Colleague concurrently changes rc1 Ben (absent -> excused) and rc2 Ada (null -> present).
    await rollCalls.setMark(colleague, rc1, ben.id, marks.excused.id);
    await rollCalls.setMark(colleague, rc2, ada.id, marks.present.id);

    // Staff submits a multi-Roll-call batch using stale expectedMarkId values.
    const conflictResult = await rollCalls.batchSetMarks(staff, [
      { rollCallId: rc2, studentId: ben.id, expectedMarkId: marks.present.id, markId: marks.absent.id },
      { rollCallId: rc2, studentId: ada.id, expectedMarkId: null, markId: marks.absent.id },
      { rollCallId: rc1, studentId: ben.id, expectedMarkId: marks.absent.id, markId: marks.present.id },
      { rollCallId: rc1, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.absent.id },
    ]);

    expect(conflictResult).toEqual({
      ok: false,
      conflicts: [
        { rollCallId: rc1, studentId: ben.id },
        { rollCallId: rc2, studentId: ada.id },
      ],
    });

    // Zero cells updated anywhere in the aborted batch.
    const [read1, read2] = await Promise.all([rollCalls.read(staff, rc1), rollCalls.read(staff, rc2)]);
    expect(read1!.students.find((s) => s.studentId === ada.id)!.markId).toBe(marks.present.id);
    expect(read1!.students.find((s) => s.studentId === ben.id)!.markId).toBe(marks.excused.id);
    expect(read2!.students.find((s) => s.studentId === ada.id)!.markId).toBe(marks.present.id);
    expect(read2!.students.find((s) => s.studentId === ben.id)!.markId).toBe(marks.present.id);

    // A non-conflicting batch with fresh expectedMarkId values still succeeds cleanly.
    const retryResult = await rollCalls.batchSetMarks(staff, [
      { rollCallId: rc1, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.absent.id },
      { rollCallId: rc2, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.absent.id },
    ]);
    expect(retryResult).toEqual({ ok: true });
    const [after1, after2] = await Promise.all([rollCalls.read(staff, rc1), rollCalls.read(staff, rc2)]);
    expect(after1!.students.find((s) => s.studentId === ada.id)!.markId).toBe(marks.absent.id);
    expect(after2!.students.find((s) => s.studentId === ada.id)!.markId).toBe(marks.absent.id);
  });

  test("saves notes with marks in one step, trimmed; a note changed meanwhile is a conflict and nothing is saved", async () => {
    const [ada, ben] = await students(2);
    const own = await fx.rollCallTitle("Batch notes");
    const { id: rc } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
    await rollCalls.setMark(staff, rc, ada.id, marks.present.id);
    await rollCalls.setNote(staff, rc, ada.id, "on time");
    await rollCalls.setMark(staff, rc, ben.id, marks.absent.id);
    await rollCalls.save(staff, rc);

    // A colleague changes Ben's note after the edits were loaded.
    await rollCalls.setNote(colleague, rc, ben.id, "called in sick");
    const stale = await rollCalls.batchSetMarks(staff, [
      { rollCallId: rc, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.absent.id, note: { expected: "on time", value: "left early" } },
      { rollCallId: rc, studentId: ben.id, expectedMarkId: marks.absent.id, markId: marks.absent.id, note: { expected: null, value: "no answer" } },
    ]);
    expect(stale).toEqual({ ok: false, conflicts: [{ rollCallId: rc, studentId: ben.id }] });
    const untouched = (await rollCalls.read(staff, rc))!.students;
    expect(untouched.find((s) => s.studentId === ada.id)).toMatchObject({ markId: marks.present.id, note: "on time" });

    const fresh = await rollCalls.batchSetMarks(staff, [
      { rollCallId: rc, studentId: ada.id, expectedMarkId: marks.present.id, markId: marks.absent.id, note: { expected: "on time", value: "  left early " } },
      { rollCallId: rc, studentId: ben.id, expectedMarkId: marks.absent.id, markId: marks.absent.id, note: { expected: "called in sick", value: "" } },
    ]);
    expect(fresh).toEqual({ ok: true });
    const after = (await rollCalls.read(staff, rc))!.students;
    expect(after.find((s) => s.studentId === ada.id)).toMatchObject({ markId: marks.absent.id, note: "left early" });
    expect(after.find((s) => s.studentId === ben.id)).toMatchObject({ markId: marks.absent.id, note: null });
  });

  test("denies Student accounts, and Roll call takers a Roll call of an earlier day, under RLS", async () => {
    const [ada] = await students(1);
    const own = await fx.rollCallTitle("Batch RLS");
    const { id: savedId } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.save(staff, savedId);
    backdateRollCalls({ [savedId]: new Date(Date.now() - 24 * 3600_000).toISOString() });

    const account = await fx.studentAccount(ada.id);
    const studentClient = await signIn(account);
    expect(
      await failure(rollCalls.batchSetMarks(studentClient, [{ rollCallId: savedId, studentId: ada.id, expectedMarkId: null, markId: marks.present.id }])),
    ).toBe(
      "errors.forbidden",
    );

    await fx.db.from("profiles").update({ roll_call_taker: true }).eq("id", account.id).throwOnError();
    const takerClient = await signIn(account);
    // Today's they may correct (modules/attendance/roll-call-takers.int.test.ts); an earlier day's is unknown to them.
    expect(
      await failure(rollCalls.batchSetMarks(takerClient, [{ rollCallId: savedId, studentId: ada.id, expectedMarkId: null, markId: marks.present.id }])),
    ).toBe(
      "errors.invalidSelection",
    );
    expect((await rollCalls.read(staff, savedId))!.students[0].markId).toBeNull();

    const today = localDayKey(new Date());
    expect((await report.read(takerClient, i18n, { from: today, to: today, title: own.id })).rows).toEqual([]);
  });
});

describe("changing a Roll call date", () => {
  test("Staff can change an open and saved Roll call date, preserving time of day, reflecting in Report", async () => {
    const i18n = createI18n(localeSettings("en"), en);
    const [ada] = await students(1);
    const own = await fx.rollCallTitle("Date edit");

    const { id } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.setMark(staff, id, ada.id, marks.present.id);
    const initial = (await rollCalls.read(staff, id))!;
    const initialParts = zonedParts(initial.startedAt);
    const threeDaysAgo = shiftDayKey(localDayKey(initial.startedAt), -3);
    const sevenDaysAgo = shiftDayKey(localDayKey(initial.startedAt), -7);

    // Change while open -> preserves wall-clock HH:mm:ss in Europe/Berlin.
    await rollCalls.setDate(staff, id, threeDaysAgo);
    const movedOpen = (await rollCalls.read(staff, id))!;
    expect(localDayKey(movedOpen.startedAt)).toBe(threeDaysAgo);
    expect(zonedParts(movedOpen.startedAt)).toMatchObject({
      hour: initialParts.hour,
      minute: initialParts.minute,
      second: initialParts.second,
    });

    // Save and verify Report places it on threeDaysAgo.
    await rollCalls.save(staff, id);
    const repBefore = await report.read(staff, i18n, { from: sevenDaysAgo, to: localDayKey(initial.startedAt), title: own.id });
    expect(repBefore.matrix.rollCalls.map((rc) => rc.day)).toEqual([threeDaysAgo]);

    // Change after saving -> updates Report.
    await rollCalls.setDate(colleague, id, sevenDaysAgo);
    const movedSaved = (await rollCalls.read(staff, id))!;
    expect(localDayKey(movedSaved.startedAt)).toBe(sevenDaysAgo);

    const repAfter = await report.read(staff, i18n, { from: sevenDaysAgo, to: localDayKey(initial.startedAt), title: own.id });
    expect(repAfter.matrix.rollCalls.map((rc) => rc.day)).toEqual([sevenDaysAgo]);
  });

  test("rejects future dates, invalid dates, Roll call takers on an earlier day, and Student accounts without changing startedAt", async () => {
    const [ada] = await students(1);
    const own = await fx.rollCallTitle("Date rejections");
    const { id: openId } = await rollCalls.start(staff, t, { titleId: own.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    const before = (await rollCalls.read(staff, openId))!.startedAt;

    const tomorrow = shiftDayKey(localDayKey(new Date()), 1);
    expect(await failure(rollCalls.setDate(staff, openId, tomorrow))).toBe("attendance.errors.futureDate");
    expect(await failure(rollCalls.setDate(staff, openId, "not-a-date"))).toBe("errors.invalidSelection");

    const account = await fx.studentAccount(ada.id);
    const studentClient = await signIn(account);
    expect(await failure(rollCalls.setDate(studentClient, openId, shiftDayKey(localDayKey(new Date()), -1)))).toBe(
      "errors.invalidSelection",
    );

    expect((await rollCalls.read(staff, openId))!.startedAt).toBe(before);

    // A Roll call taker moves today's ones (modules/attendance/roll-call-takers.int.test.ts), never an earlier day's.
    const lastWeek = shiftDayKey(localDayKey(new Date()), -7);
    await rollCalls.setDate(staff, openId, lastWeek);
    const moved = (await rollCalls.read(staff, openId))!.startedAt;
    await fx.db.from("profiles").update({ roll_call_taker: true }).eq("id", account.id).throwOnError();
    const takerClient = await signIn(account);
    expect(await failure(rollCalls.setDate(takerClient, openId, shiftDayKey(localDayKey(new Date()), -1)))).toBe(
      "errors.invalidSelection",
    );

    expect((await rollCalls.read(staff, openId))!.startedAt).toBe(moved);
  });
});
