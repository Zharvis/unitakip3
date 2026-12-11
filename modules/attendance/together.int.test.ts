// Two staff members taking the same open Roll call at once (#106), against the local stack: the
// last write wins per student, never blocked, and each row tells both who marked it and when.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let a: UserClient;
let b: UserClient;
let aUser: { id: string; name: string };
let bUser: { id: string; name: string };
let title: number;
let marks: Awaited<ReturnType<typeof fx.seededMarks>>;

beforeAll(async () => {
  const users = await Promise.all([fx.staff(), fx.staff()]);
  [a, b] = await Promise.all(users.map(signIn));
  const name = async (id: string) => (await fx.db.from("profiles").select("full_name").eq("id", id).single()).data!.full_name;
  [aUser, bUser] = await Promise.all(users.map(async (u) => ({ id: u.id, name: await name(u.id) })));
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
