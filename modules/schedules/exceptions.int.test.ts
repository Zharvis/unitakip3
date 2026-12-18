// The Exceptions module (modules/schedules/exceptions.ts) through its interface, against the local stack, signed
// in as staff and as Student accounts, so RLS applies.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as board from "@/modules/schedules/board";
import * as exceptions from "@/modules/schedules/exceptions";
import { pastByDay, periodWindow } from "@/modules/schedules/exception-days";
import * as students from "@/lib/students";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localToDate } from "@/lib/time";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
});

/** Facility-local input times, as the exception form sends them, and their instants. */
const START = "2026-12-01T09:00";
const END = "2026-12-01T10:30";
const iso = (local: string) => localToDate(local).toISOString();
/** A "now" before every Exception here, so none is hidden for having ended. */
const BEFORE = localToDate("2026-11-30T12:00");

describe("add", () => {
  test("adds an Exception for the Student, listed with its location", async () => {
    const student = await fx.student();
    const doctor = await fx.location("Doctor");

    const id = await exceptions.add(staff, student.id, {
      startsAt: START,
      endsAt: END,
      locationId: doctor.id,
      title: " Dentist ",
      note: "Bring the card",
    });

    expect(await exceptions.recentOf(staff, student.id, BEFORE)).toMatchObject([
      {
        id,
        studentId: student.id,
        startsAt: iso(START),
        endsAt: iso(END),
        title: "Dentist",
        note: "Bring the card",
        location: { id: doctor.id, name: doctor.name, color: doctor.color },
      },
    ]);
  });

  test("rejects an end before or at the start, an unreadable date and an empty title, adding nothing", async () => {
    const student = await fx.student();
    const doctor = await fx.location("Doctor");
    const fields = { startsAt: START, endsAt: END, locationId: doctor.id, title: "Dentist", note: null };

    const rejected = [
      [{ ...fields, endsAt: "2026-12-01T08:00" }, "errors.endAfterStart"],
      [{ ...fields, endsAt: START }, "errors.endAfterStart"],
      [{ ...fields, startsAt: "" }, "errors.invalidDateTime"],
      [{ ...fields, startsAt: "tomorrow" }, "errors.invalidDateTime"],
      [{ ...fields, endsAt: "2026-13-01T10:00" }, "errors.invalidDateTime"],
      [{ ...fields, endsAt: "2026-02-30T10:00" }, "errors.invalidDateTime"],
      [{ ...fields, endsAt: "2026-12-01T24:30" }, "errors.invalidDateTime"],
      [{ ...fields, title: "   " }, "errors.titleRequired"],
      [{ ...fields, title: undefined }, "errors.titleRequired"],
      [{ ...fields, locationId: "x" }, "errors.invalidSelection"],
      [{ ...fields, note: 5 }, "errors.invalidSelection"],
      [null, "errors.invalidSelection"],
    ] as const;
    for (const [bad, key] of rejected) {
      await expect(exceptions.add(staff, student.id, bad), key).rejects.toMatchObject({ key });
    }

    expect(await exceptions.recentOf(staff, student.id, BEFORE)).toEqual([]);
  });

  test("an empty note is none; an unknown location or Student is an invalid selection", async () => {
    const student = await fx.student();
    const doctor = await fx.location("Doctor");
    const fields = { startsAt: START, endsAt: END, locationId: doctor.id, title: "Dentist", note: "  " };

    await exceptions.add(staff, student.id, fields);

    expect(await exceptions.recentOf(staff, student.id, BEFORE)).toMatchObject([{ note: null }]);
    await expect(exceptions.add(staff, student.id, { ...fields, locationId: 2 ** 52 })).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(exceptions.add(staff, 2 ** 52, fields)).rejects.toMatchObject({ key: "errors.invalidSelection" });
  });
});

describe("add for several students", () => {
  test("gives each active Student their own Exception, independent afterwards", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const ben = await fx.student({ firstName: "Ben" });
    const trip = await fx.location("Museum");
    const fields = { startsAt: START, endsAt: END, locationId: trip.id, title: "Class trip", note: null };

    const result = await exceptions.add(staff, [ada.id, ben.id, ada.id], fields);

    expect(result).toMatchObject({ added: 2, skipped: 0 });
    const [adas] = await exceptions.recentOf(staff, ada.id, BEFORE);
    const [bens] = await exceptions.recentOf(staff, ben.id, BEFORE);
    expect(result.ids.toSorted()).toEqual([adas.id, bens.id].toSorted());
    expect(bens).toMatchObject({ studentId: ben.id, title: "Class trip", location: { id: trip.id } });

    await exceptions.edit(staff, adas.id, { ...fields, title: "Exam" });
    await exceptions.remove(staff, bens.id);
    expect(await exceptions.recentOf(staff, ada.id, BEFORE)).toMatchObject([{ id: adas.id, title: "Exam" }]);
    expect(await exceptions.recentOf(staff, ben.id, BEFORE)).toEqual([]);
  });

  test("skips inactive Students and counts them", async () => {
    const active = await fx.student();
    const inactive = await fx.student({ isActive: false });
    const trip = await fx.location("Museum");
    const fields = { startsAt: START, endsAt: END, locationId: trip.id, title: "Class trip", note: null };

    expect(await exceptions.add(staff, [active.id, inactive.id], fields)).toMatchObject({ added: 1, skipped: 1 });

    expect(await exceptions.recentOf(staff, active.id, BEFORE)).toHaveLength(1);
    expect(await exceptions.recentOf(staff, inactive.id, BEFORE)).toEqual([]);
  });

  test("adds for nobody when anything fails, such as an unknown location or Student", async () => {
    const ada = await fx.student();
    const ben = await fx.student();
    const trip = await fx.location("Museum");
    const fields = { startsAt: START, endsAt: END, locationId: trip.id, title: "Class trip", note: null };

    await expect(exceptions.add(staff, [ada.id, ben.id], { ...fields, locationId: 2 ** 52 })).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(exceptions.add(staff, [ada.id, 2 ** 52], fields)).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(exceptions.add(staff, [ada.id, "x"], fields)).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });

    expect(await exceptions.recentOf(staff, ada.id, BEFORE)).toEqual([]);
    expect(await exceptions.recentOf(staff, ben.id, BEFORE)).toEqual([]);
  });

  test("rejects an empty selection and more than MAX_STUDENTS Students", async () => {
    const ada = await fx.student();
    const trip = await fx.location("Museum");
    const fields = { startsAt: START, endsAt: END, locationId: trip.id, title: "Class trip", note: null };
    const tooMany = [ada.id, ...Array.from({ length: exceptions.MAX_STUDENTS }, (_, i) => 2 ** 52 - i)];

    await expect(exceptions.add(staff, [], fields)).rejects.toMatchObject({ key: "errors.pickStudents" });
    await expect(exceptions.add(staff, tooMany, fields)).rejects.toMatchObject({
      key: "errors.tooManySelected",
      values: { max: 100 },
    });

    expect(await exceptions.recentOf(staff, ada.id, BEFORE)).toEqual([]);
  });
});

describe("edit", () => {
  test("changes start, end, location, title and note in place; the Student stays", async () => {
    const student = await fx.student();
    const other = await fx.student();
    const doctor = await fx.location("Doctor");
    const exam = await fx.location("Exam hall");
    const id = await exceptions.add(staff, student.id, {
      startsAt: START,
      endsAt: END,
      locationId: doctor.id,
      title: "Dentist",
      note: "Bring the card",
    });

    await exceptions.edit(staff, id, {
      startsAt: "2026-12-02T13:15",
      endsAt: "2026-12-02T17:00",
      locationId: exam.id,
      title: "Exam",
      note: "",
      // Not an editable field: ignored.
      studentId: other.id,
    });

    expect(await exceptions.recentOf(staff, student.id, BEFORE)).toMatchObject([
      {
        id,
        studentId: student.id,
        startsAt: iso("2026-12-02T13:15"),
        endsAt: iso("2026-12-02T17:00"),
        title: "Exam",
        note: null,
        location: { id: exam.id },
      },
    ]);
    expect(await exceptions.recentOf(staff, other.id, BEFORE)).toEqual([]);
  });

  test("rejects what add rejects and leaves the Exception as it was", async () => {
    const student = await fx.student();
    const doctor = await fx.location("Doctor");
    const fields = { startsAt: START, endsAt: END, locationId: doctor.id, title: "Dentist", note: null };
    const id = await exceptions.add(staff, student.id, fields);

    await expect(exceptions.edit(staff, id, { ...fields, endsAt: "2026-12-01T08:00" })).rejects.toMatchObject({
      key: "errors.endAfterStart",
    });
    await expect(exceptions.edit(staff, id, { ...fields, startsAt: "2026-12-01" })).rejects.toMatchObject({
      key: "errors.invalidDateTime",
    });
    await expect(exceptions.edit(staff, id, { ...fields, title: "" })).rejects.toMatchObject({
      key: "errors.titleRequired",
    });

    expect(await exceptions.recentOf(staff, student.id, BEFORE)).toMatchObject([
      { id, startsAt: iso(START), endsAt: iso(END), title: "Dentist" },
    ]);
  });

  test("the board follows an edit: the Exception is the Block inside its new window, not outside it", async () => {
    const student = await fx.student();
    const doctor = await fx.location("Doctor");
    const fields = { startsAt: START, endsAt: END, locationId: doctor.id, title: "Dentist", note: null };
    const id = await exceptions.add(staff, student.id, fields);

    await exceptions.edit(staff, id, { ...fields, startsAt: "2026-12-01T14:00", endsAt: "2026-12-01T15:00" });

    const at = (local: string) => board.now(staff, t, localToDate(local), student.id);
    expect(await at("2026-12-01T14:30")).toMatchObject({
      locationId: doctor.id,
      block: { source: "exception", label: "Dentist" },
      startsAt: iso("2026-12-01T14:00"),
      endsAt: iso("2026-12-01T15:00"),
    });
    expect((await at("2026-12-01T09:30"))?.block.source).not.toBe("exception");
  });

  test("an Exception that no longer exists can't be edited", async () => {
    const doctor = await fx.location("Doctor");
    const fields = { startsAt: START, endsAt: END, locationId: doctor.id, title: "Dentist", note: null };

    await expect(exceptions.edit(staff, 2 ** 52, fields)).rejects.toMatchObject({ key: "errors.exceptionGone" });
  });
});

describe("remove", () => {
  test("deletes one Exception; one that no longer exists can't be removed", async () => {
    const student = await fx.student();
    const doctor = await fx.location("Doctor");
    const fields = { startsAt: START, endsAt: END, locationId: doctor.id, title: "Dentist", note: null };
    const gone = await exceptions.add(staff, student.id, fields);
    const kept = await exceptions.add(staff, student.id, { ...fields, title: "Exam" });

    await exceptions.remove(staff, gone);

    expect(await exceptions.recentOf(staff, student.id, BEFORE)).toMatchObject([{ id: kept }]);
    await expect(exceptions.remove(staff, gone)).rejects.toMatchObject({ key: "errors.exceptionGone" });
  });

  test("a removed Exception is put back unchanged (Undo)", async () => {
    const student = await fx.student();
    const doctor = await fx.location("Doctor");
    const id = await exceptions.add(staff, student.id, { startsAt: START, endsAt: END, locationId: doctor.id, title: "Dentist", note: "Bring the card" });
    const [before] = await exceptions.recentOf(staff, student.id, BEFORE);

    await exceptions.remove(staff, id);
    await exceptions.restore(staff, {
      studentId: student.id,
      startsAt: before.startsAt,
      endsAt: before.endsAt,
      locationId: before.location.id,
      title: before.title,
      note: before.note,
    });

    const { studentId, startsAt, endsAt, title, note, location, creator } = before;
    expect(await exceptions.recentOf(staff, student.id, BEFORE)).toMatchObject([{ studentId, startsAt, endsAt, title, note, location, creator }]);
  });

  test.each([
    ["an end before the start", { startsAt: iso(END), endsAt: iso(START) }, "errors.endAfterStart"],
    ["a time that is no instant", { startsAt: "soon" }, "errors.invalidDateTime"],
  ])("putting one back with %s is refused", async (_, change, key) => {
    const student = await fx.student();
    const doctor = await fx.location("Doctor");
    const removed = { studentId: student.id, startsAt: iso(START), endsAt: iso(END), locationId: doctor.id, title: "Dentist", note: null };

    await expect(exceptions.restore(staff, { ...removed, ...change })).rejects.toMatchObject({ key });
  });
});

describe("recentOf", () => {
  test("is the Student's Exceptions by start, without those that ended more than a week ago", async () => {
    const student = await fx.student();
    const other = await fx.student();
    const doctor = await fx.location("Doctor");
    const now = localToDate("2026-12-10T12:00");
    const on = (from: string, to: string, title: string) =>
      fx.exception(student.id, { startsAt: iso(from), endsAt: iso(to), locationId: doctor.id, title });
    const upcoming = await on("2026-12-11T09:00", "2026-12-11T10:00", "Upcoming");
    const running = await on("2026-12-09T09:00", "2026-12-12T10:00", "Running");
    const endedRecently = await on("2026-12-03T09:00", "2026-12-03T13:00", "Ended six days ago");
    await on("2026-12-01T09:00", "2026-12-03T11:00", "Ended over a week ago");
    await fx.exception(other.id, { startsAt: iso(START), endsAt: iso(END), locationId: doctor.id });

    const listed = await exceptions.recentOf(staff, student.id, now);

    expect(listed.map((e) => e.id)).toEqual([endedRecently.id, running.id, upcoming.id]);
  });
});

describe("inPeriod", () => {
  const NOW = localToDate("2026-12-10T12:00");
  const UNTIL = localToDate("2026-12-25T00:00");

  test("is everyone's running and upcoming Exceptions by start, with the Student, without ended or later ones", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const ben = await fx.student({ firstName: "Ben" });
    const doctor = await fx.location("Doctor");
    const on = (studentId: number, from: string, to: string, title: string) =>
      fx.exception(studentId, { startsAt: iso(from), endsAt: iso(to), locationId: doctor.id, title });
    const upcomingBen = await on(ben.id, "2026-12-12T09:00", "2026-12-12T10:00", "Exam");
    const running = await on(ada.id, "2026-12-09T09:00", "2026-12-11T10:00", "Trip");
    const upcomingAda = await on(ada.id, "2026-12-11T08:00", "2026-12-11T09:00", "Dentist");
    const lastMinute = await on(ben.id, "2026-12-24T23:30", "2026-12-26T10:00", "Christmas");
    await on(ada.id, "2026-12-09T09:00", "2026-12-10T12:00", "Ended just now");
    await on(ben.id, "2026-12-25T00:00", "2026-12-25T10:00", "After the period");
    const mine = new Set([ada.id, ben.id]);

    const listed = (await exceptions.inPeriod(staff, { from: NOW, until: UNTIL })).filter((e) => mine.has(e.studentId));

    expect(listed.map((e) => e.id)).toEqual([running.id, upcomingAda.id, upcomingBen.id, lastMinute.id]);
    expect(listed[0]).toMatchObject({
      studentId: ada.id,
      student: { publicId: ada.public_id, firstName: "Ada", lastName: ada.last_name },
      startsAt: iso("2026-12-09T09:00"),
      endsAt: iso("2026-12-11T10:00"),
      title: "Trip",
      location: { id: doctor.id, name: doctor.name },
    });
  });

  test.each([
    // NOW is Thursday 10 December: last week is Monday 30 November to Sunday 6 December.
    { range: "week" as const, titles: ["Still away", "Weekend trip", "Monday class"] },
    // The last 30 days run from 10 November until now; one starting later is upcoming, not past.
    { range: "30" as const, titles: ["Ended this morning", "Still away", "Weekend trip", "Monday class", "Sunday before", "Mid November"] },
  ])("looking back on $range lists the Exceptions in that range, ended ones too, by start", async ({ range, titles }) => {
    const ada = await fx.student({ firstName: "Ada" });
    const ben = await fx.student({ firstName: "Ben" });
    const doctor = await fx.location("Doctor");
    const on = (studentId: number, from: string, to: string, title: string) =>
      fx.exception(studentId, { startsAt: iso(from), endsAt: iso(to), locationId: doctor.id, title });
    await on(ada.id, "2026-11-01T09:00", "2026-11-02T10:00", "Too long ago");
    await on(ben.id, "2026-11-15T09:00", "2026-11-15T10:00", "Mid November");
    await on(ada.id, "2026-11-29T09:00", "2026-11-29T23:59", "Sunday before");
    await on(ben.id, "2026-11-30T08:00", "2026-11-30T09:00", "Monday class");
    await on(ada.id, "2026-12-05T10:00", "2026-12-06T18:00", "Weekend trip");
    await on(ben.id, "2026-12-06T20:00", "2026-12-11T10:00", "Still away");
    await on(ada.id, "2026-12-10T08:00", "2026-12-10T11:00", "Ended this morning");
    await on(ben.id, "2026-12-10T15:00", "2026-12-10T16:00", "Later today");
    const mine = new Set([ada.id, ben.id]);

    const listed = (await exceptions.inPeriod(staff, periodWindow(NOW, { kind: "past", range }))).filter((e) => mine.has(e.studentId));

    // Newest day first, as the overview shows them.
    expect(pastByDay(listed).flatMap((d) => d.items.map((e) => e.title))).toEqual(titles);
  });

  test("an Exception added from the overview, for a Student picked under its Group filter, is listed there", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const group = await fx.group("Overview", [ada.id]);
    const doctor = await fx.location("Doctor");

    // The overview's dialog offers the filtered Group's active members.
    const [picked] = await students.active(staff, { groupId: group.id });
    expect(picked?.id).toBe(ada.id);
    const form = new FormData();
    for (const [k, v] of Object.entries({
      starts_at: "2026-12-11T09:00",
      ends_at: "2026-12-11T10:00",
      location_id: String(doctor.id),
      title: "Dentist",
      note: "",
    }))
      form.set(k, v);
    const id = await exceptions.add(staff, picked.id, exceptions.fieldsFromForm(form));

    expect(await exceptions.inPeriod(staff, { from: NOW, until: UNTIL, groupId: group.id })).toMatchObject([
      { id, studentId: ada.id, title: "Dentist", note: null, startsAt: iso("2026-12-11T09:00") },
    ]);
  });

  test("leaves out inactive Students' Exceptions", async () => {
    const active = await fx.student();
    const inactive = await fx.student({ isActive: false });
    const doctor = await fx.location("Doctor");
    const shown = await fx.exception(active.id, { startsAt: iso("2026-12-11T09:00"), endsAt: iso("2026-12-11T10:00"), locationId: doctor.id });
    const hidden = await fx.exception(inactive.id, { startsAt: iso("2026-12-11T09:00"), endsAt: iso("2026-12-11T10:00"), locationId: doctor.id });

    const ids = (await exceptions.inPeriod(staff, { from: NOW, until: UNTIL })).map((e) => e.id);

    expect(ids).toContain(shown.id);
    expect(ids).not.toContain(hidden.id);
  });

  test("a Group or Club filter narrows it to the current members", async () => {
    const inGroup = await fx.student();
    const inClub = await fx.student();
    const inBoth = await fx.student();
    const outside = await fx.student();
    const group = await fx.group("Study hall", [inGroup.id, inBoth.id]);
    const club = await fx.club("Football", [inClub.id, inBoth.id]);
    const doctor = await fx.location("Doctor");
    const byStudent = new Map<number, number>();
    for (const s of [inGroup, inClub, inBoth, outside]) {
      const e = await fx.exception(s.id, { startsAt: iso("2026-12-11T09:00"), endsAt: iso("2026-12-11T10:00"), locationId: doctor.id });
      byStudent.set(e.id, s.id);
    }
    const studentsIn = async (groupId: number | null) =>
      (await exceptions.inPeriod(staff, { from: NOW, until: UNTIL, groupId }))
        .filter((e) => byStudent.has(e.id))
        .map((e) => e.studentId)
        .sort();

    expect(await studentsIn(group.id)).toEqual([inGroup.id, inBoth.id].sort());
    expect(await studentsIn(club.id)).toEqual([inClub.id, inBoth.id].sort());
    expect(await studentsIn(null)).toEqual([inGroup.id, inClub.id, inBoth.id, outside.id].sort());
    expect(await studentsIn(2 ** 52)).toEqual([]);
  });

  test("a Group or Club with no members narrows it to nobody", async () => {
    const student = await fx.student();
    const empty = await fx.group("Empty hall", []);
    const doctor = await fx.location("Doctor");
    await fx.exception(student.id, { startsAt: iso("2026-12-11T09:00"), endsAt: iso("2026-12-11T10:00"), locationId: doctor.id });

    expect(await exceptions.inPeriod(staff, { from: NOW, until: UNTIL, groupId: empty.id })).toEqual([]);
  });

  test("a Student account sees only its own", async () => {
    const own = await fx.student();
    const other = await fx.student();
    const doctor = await fx.location("Doctor");
    const fields = { startsAt: iso("2026-12-11T09:00"), endsAt: iso("2026-12-11T10:00"), locationId: doctor.id };
    const mine = await fx.exception(own.id, fields);
    await fx.exception(other.id, fields);
    const db = await signIn(await fx.studentAccount(own.id));

    expect((await exceptions.inPeriod(db, { from: NOW, until: UNTIL })).map((e) => e.id)).toEqual([mine.id]);
  });
});

describe("a Student account", () => {
  test("reads its own Exceptions only and is refused every write", async () => {
    const own = await fx.student();
    const other = await fx.student();
    const doctor = await fx.location("Doctor");
    const fields = { startsAt: START, endsAt: END, locationId: doctor.id, title: "Dentist", note: null };
    const mine = await exceptions.add(staff, own.id, fields);
    await exceptions.add(staff, other.id, fields);
    const db = await signIn(await fx.studentAccount(own.id));

    // Staff profiles aren't readable to a Student account: who added it is unknown, not an error.
    expect(await exceptions.recentOf(db, own.id, BEFORE)).toMatchObject([{ id: mine, title: "Dentist", creator: null }]);
    expect(await exceptions.recentOf(staff, own.id, BEFORE)).toMatchObject([{ id: mine, creator: { name: expect.any(String) } }]);
    expect(await exceptions.recentOf(db, other.id, BEFORE)).toEqual([]);

    await expect(exceptions.add(db, own.id, fields)).rejects.toMatchObject({ key: "errors.forbidden" });
    await expect(exceptions.edit(db, mine, { ...fields, title: "Free day" })).rejects.toMatchObject({
      key: "errors.exceptionGone",
    });
    await expect(exceptions.remove(db, mine)).rejects.toMatchObject({ key: "errors.exceptionGone" });

    expect(await exceptions.recentOf(staff, own.id, BEFORE)).toMatchObject([{ id: mine, title: "Dentist" }]);
  });
});
