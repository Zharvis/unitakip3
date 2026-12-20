// Two people in the same Roll call at once, against the local stack. Taking an open one (#106), two
// staff members: the last write wins per student, never blocked, and each row tells both who marked
// it and when. Correcting today's saved one under Edit, staff and a Roll call taker (#352): each
// is Working on it for the other, and a save checks each student against what its sender loaded,
// so the first save of a student wins and the later one is stopped until reloaded.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as rollCalls from "@/modules/attendance/roll-calls";
import * as workingOn from "@/modules/attendance/working-on";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let a: UserClient;
let b: UserClient;
let taker: UserClient;
let aUser: { id: string; name: string };
let bUser: { id: string; name: string };
let takerUser: { id: string; name: string };
let title: number;
let marks: Awaited<ReturnType<typeof fx.seededMarks>>;

beforeAll(async () => {
  const takerStudent = await fx.student({ firstName: "Tuna" });
  const users = await Promise.all([fx.staff(), fx.staff(), fx.rollCallTaker(takerStudent.id)]);
  [a, b, taker] = await Promise.all(users.map(signIn));
  const name = async (id: string) => (await fx.db.from("profiles").select("full_name").eq("id", id).single()).data!.full_name;
  [aUser, bUser, takerUser] = await Promise.all(users.map(async (u) => ({ id: u.id, name: await name(u.id) })));
  title = (await fx.rollCallTitle("Shared roll call")).id;
  marks = await fx.seededMarks();
});

async function started() {
  const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
  const { id } = await rollCalls.start(a, t, { titleId: title, scope: { kind: "selection" }, studentIds: [ada.id, ben.id] });
  return { id, ada: ada.id, ben: ben.id };
}

/** One student's row as `client` reads it. */
const row = async (client: UserClient, id: number, studentId: number) =>
  (await rollCalls.read(client, id))!.students.find((s) => s.studentId === studentId);

describe("marking a Roll call together", () => {
  test("each sees the other's mark with who marked it and when", async () => {
    const { id, ada, ben } = await started();

    await rollCalls.setMark(a, id, ada, marks.present.id);
    await rollCalls.setMark(b, id, ben, marks.absent.id);

    for (const client of [a, b]) {
      expect(await row(client, id, ada)).toMatchObject({ markId: marks.present.id, markedById: aUser.id, markedBy: aUser.name });
      expect(await row(client, id, ben)).toMatchObject({ markId: marks.absent.id, markedById: bUser.id, markedBy: bUser.name });
    }
  });

  test("the later mark on the same student wins, for both, with its marker and a later time", async () => {
    const { id, ada } = await started();

    await rollCalls.setMark(a, id, ada, marks.present.id);
    const first = (await row(a, id, ada))!;
    await rollCalls.setMark(b, id, ada, marks.absent.id);

    for (const client of [a, b]) {
      const now = (await row(client, id, ada))!;
      expect(now).toMatchObject({ markId: marks.absent.id, markedById: bUser.id, markedBy: bUser.name });
      expect(Date.parse(now.markedAt!)).toBeGreaterThan(Date.parse(first.markedAt!));
    }

    // And back again: A isn't blocked by B's mark.
    await rollCalls.setMark(a, id, ada, null);
    expect(await row(b, id, ada)).toMatchObject({ markId: null, markedById: aUser.id });
  });

  test("a colleague's note, and students added or removed, show on the other's read", async () => {
    const { id, ada, ben } = await started();
    const cem = await fx.student({ firstName: "Cem" });

    await rollCalls.setNote(b, id, ada, "at the gym");
    await rollCalls.addStudents(b, t, id, [cem.id]);
    await rollCalls.removeStudent(b, id, ben);

    const seen = (await rollCalls.read(a, id))!;
    expect(seen.students.map((s) => s.studentId).sort((x, y) => x - y)).toEqual([ada, cem.id].sort((x, y) => x - y));
    expect(seen.students.find((s) => s.studentId === ada)).toMatchObject({ note: "at the gym", markedById: bUser.id });
  });
});

describe("correcting today's saved Roll call together: staff and a Roll call taker under Edit", () => {
  /** Today's Roll call, started and saved by staff, with Ada present and Ben unmarked. */
  async function saved() {
    const rc = await started();
    await rollCalls.setMark(a, rc.id, rc.ada, marks.present.id);
    await rollCalls.save(a, rc.id);
    return rc;
  }

  test("each is Working on it for the other while both correct it", async () => {
    const { id } = await saved();

    // What each one's poll does under Edit.
    await Promise.all([workingOn.record(a, id), workingOn.record(taker, id)]);

    expect((await workingOn.read(a, [id])).get(id)).toEqual([{ userId: takerUser.id, name: takerUser.name }]);
    expect((await workingOn.read(taker, [id])).get(id)).toEqual([{ userId: aUser.id, name: aUser.name }]);
  });

  test("corrections to different students both save, each with its marker", async () => {
    const { id, ada, ben } = await saved();

    expect(await rollCalls.batchSetMarks(a, [{ rollCallId: id, studentId: ada, expectedMarkId: marks.present.id, markId: marks.absent.id }])).toEqual({ ok: true });
    expect(await rollCalls.batchSetMarks(taker, [{ rollCallId: id, studentId: ben, expectedMarkId: null, markId: marks.present.id }])).toEqual({ ok: true });

    for (const client of [a, taker]) {
      expect(await row(client, id, ada)).toMatchObject({ markId: marks.absent.id, markedById: aUser.id });
      expect(await row(client, id, ben)).toMatchObject({ markId: marks.present.id, markedById: takerUser.id });
    }
  });

  test("the first to save a student wins; the other's save stops whole, and goes through once reloaded", async () => {
    const { id, ada, ben } = await saved();
    // Both turned on Edit with Ada present and Ben unmarked; staff save first.
    expect(await rollCalls.batchSetMarks(a, [{ rollCallId: id, studentId: ada, expectedMarkId: marks.present.id, markId: marks.absent.id }])).toEqual({ ok: true });

    const theirs = [
      { rollCallId: id, studentId: ada, expectedMarkId: marks.present.id, markId: marks.excused.id },
      { rollCallId: id, studentId: ben, expectedMarkId: null, markId: marks.present.id },
    ];
    expect(await rollCalls.batchSetMarks(taker, theirs)).toEqual({ ok: false, conflicts: [{ rollCallId: id, studentId: ada }] });
    expect(await row(taker, id, ada)).toMatchObject({ markId: marks.absent.id, markedById: aUser.id });
    expect(await row(taker, id, ben)).toMatchObject({ markId: null });

    // Reloaded, the taker corrects Ada again from staff's mark: the later mark wins.
    const reloaded = (await row(taker, id, ada))!;
    expect(await rollCalls.batchSetMarks(taker, [{ ...theirs[0], expectedMarkId: reloaded.markId }, theirs[1]])).toEqual({ ok: true });
    for (const client of [a, taker]) {
      expect(await row(client, id, ada)).toMatchObject({ markId: marks.excused.id, markedById: takerUser.id });
      expect(await row(client, id, ben)).toMatchObject({ markId: marks.present.id, markedById: takerUser.id });
    }
  });
});
