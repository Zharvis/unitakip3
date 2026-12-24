// The board's Block in a Roll call, against the local stack with Schedules' real board read: the
// snapshot each student row stores when the student is added (at the start or later), and the
// "Expected at a Location now" scope. The tests share one Facility, so each puts its students at a
// Location of its own, through an Exception spanning now.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;
let title: number;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
  title = (await fx.rollCallTitle("Block check")).id;
});

const minute = 60_000;
const now = Math.floor(Date.now() / minute) * minute;
const around = (from: number, to: number) => ({
  startsAt: new Date(now + from * minute).toISOString(),
  endsAt: new Date(now + to * minute).toISOString(),
});

/** Puts a student at `locationId` right now, in an Exception titled `title`. */
const expectedAt = (studentId: number, locationId: number, title = "Exam") =>
  fx.exception(studentId, { ...around(-60, 60), locationId, title });

const rowOf = async (id: number, studentId: number) => (await rollCalls.read(staff, id))!.students.find((s) => s.studentId === studentId)!;
const sorted = (ids: number[]) => [...ids].sort((a, b) => a - b);

describe("the Block snapshot", () => {
  test("each student row stores the Block the board gives them at the start", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben", outsidePaused: true })]);
    const hall = await fx.location("Exam hall");
    const facility = await fx.systemLocation("facility");
    await expectedAt(ada.id, hall.id);

    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });

    expect((await rowOf(id, ada.id)).block).toEqual({
      label: "Exam",
      source: "exception",
      detail: null,
      location: { name: hall.name, color: hall.color },
    });
    expect((await rowOf(id, ben.id)).block).toEqual({
      label: facility.name,
      source: "default",
      detail: null,
      location: { name: facility.name, color: facility.color },
    });
  });

  test("a schedule change after the start leaves the stored snapshot as it was", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hall = await fx.location("Exam hall");
    const gym = await fx.location("Gym");
    const exam = await expectedAt(ada.id, hall.id);
    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id] });
    const before = (await rowOf(id, ada.id)).block;

    await fx.db.from("student_exceptions").delete().eq("id", exam.id);
    await expectedAt(ada.id, gym.id, "Sports");
    await fx.db.from("locations").update({ name: `${hall.name} (renamed)` }).eq("id", hall.id);

    expect((await rowOf(id, ada.id)).block).toEqual(before);
    expect(before).toMatchObject({ label: "Exam", location: { name: hall.name } });
  });

  test("a student added later gets the Block of the moment they are added", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const hall = await fx.location("Exam hall");
    const gym = await fx.location("Gym");
    await expectedAt(ada.id, hall.id);
    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id] });

    await expectedAt(ben.id, gym.id, "Sports");
    await rollCalls.addStudents(staff, t, id, [ben.id]);

    expect((await rowOf(id, ben.id)).block).toEqual({
      label: "Sports",
      source: "exception",
      detail: null,
      location: { name: gym.name, color: gym.color },
    });
    expect((await rowOf(id, ada.id)).block).toMatchObject({ label: "Exam" });
  });
});

describe("Expected at a Location now", () => {
  test("chooses exactly the active Students the board puts at that Location", async () => {
    const [ada, ben, cem] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" }), fx.student({ firstName: "Cem" })]);
    const away = await fx.student({ firstName: "Away", isActive: false });
    const hall = await fx.location("Exam hall");
    const gym = await fx.location("Gym");
    await Promise.all([expectedAt(ada.id, hall.id), expectedAt(ben.id, hall.id), expectedAt(away.id, hall.id), expectedAt(cem.id, gym.id)]);
    // Ben's Exception at the hall is over by then: at that moment only Ada is there.
    const later = new Date(now + 90 * minute);
    await fx.exception(ada.id, { ...around(80, 100), locationId: hall.id });

    expect(sorted(await rollCalls.scopeStudents(staff, { kind: "location", id: hall.id }))).toEqual(sorted([ada.id, ben.id]));
    expect(await rollCalls.scopeStudents(staff, { kind: "location", id: hall.id }, later)).toEqual([ada.id]);
  });

  test("records the Location's name as the scope", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hall = await fx.location("Exam hall");
    await expectedAt(ada.id, hall.id);

    const chosen = await rollCalls.scopeStudents(staff, { kind: "location", id: hall.id });
    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "location", id: hall.id }, studentIds: chosen });

    expect((await rollCalls.read(staff, id))!.scope).toEqual({ kind: "location", label: hall.name });
  });

  test("an unknown Location is an invalid selection", async () => {
    const error = await rollCalls.scopeStudents(staff, { kind: "location", id: 2_000_000_000 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).key).toBe("errors.invalidSelection");
  });
});

describe("a Prefilled mark (ADR 0009)", () => {
  test("an Exception at a linked Location gives its mark from no person; another Block there doesn't", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const home = await fx.location("Home");
    const ev = await fx.rollCallMark("Ev");
    await fx.db.from("roll_call_mark_locations").insert({ mark_id: ev.id, location_id: home.id }).throwOnError();
    await expectedAt(ada.id, home.id, "Weekend at home");

    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });

    expect(await rowOf(id, ada.id)).toMatchObject({ markId: ev.id, prefilled: true, markedById: null, markedBy: null });
    expect((await rowOf(id, ada.id)).markedAt).not.toBeNull();
    expect(await rowOf(id, ben.id)).toMatchObject({ markId: null, prefilled: false });

    // Staff change it: their own mark now.
    await rollCalls.setMark(staff, id, ada.id, null);
    expect(await rowOf(id, ada.id)).toMatchObject({ markId: null, prefilled: false, markedById: expect.any(String) });
  });

  test("a student removed with a Prefilled mark is put back with it, still from no person", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const home = await fx.location("Home");
    const ev = await fx.rollCallMark("Ev");
    await fx.db.from("roll_call_mark_locations").insert({ mark_id: ev.id, location_id: home.id }).throwOnError();
    await expectedAt(ada.id, home.id, "Weekend at home");
    const { id } = await rollCalls.start(staff, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.setNote(staff, id, ada.id, "picked up by dad");

    await rollCalls.removeStudent(staff, id, ada.id);
    await rollCalls.restoreStudent(staff, t, id, { studentId: ada.id, markId: ev.id, note: "picked up by dad", prefilled: true });

    expect(await rowOf(id, ada.id)).toMatchObject({ markId: ev.id, prefilled: true, note: "picked up by dad" });
  });
});
