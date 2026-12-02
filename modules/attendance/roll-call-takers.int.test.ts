// What a Roll call taker (docs/CONTEXT.md, "Roll call taker"; ADR 0008) sees of Attendance,
// through its data layer against the local stack, next to staff and a plain Student account:
// every open Roll call, read-only here, never a Block, the Report or a student's history. The
// stack is shared, so each test looks only at the Roll calls and students it made.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import { hubSummary } from "@/modules/attendance/hub-summary";
import * as lists from "@/modules/attendance/lists";
import * as report from "@/modules/attendance/report";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { ofStudent } from "@/modules/attendance/student-roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const { t } = i18n;

let staff: UserClient;
let taker: UserClient;
let plain: UserClient;
let takerStudentId: number;

beforeAll(async () => {
  const [takerStudent, plainStudent] = await Promise.all([fx.student({ firstName: "Taker" }), fx.student({ firstName: "Plain" })]);
  takerStudentId = takerStudent.id;
  [staff, taker, plain] = await Promise.all([
    fx.staff().then(signIn),
    fx.rollCallTaker(takerStudent.id).then(signIn),
    fx.studentAccount(plainStudent.id).then(signIn),
  ]);
});

/** Staff start a Roll call under a title of its own for `studentIds`; saved unless `open`. */
async function staffRollCall(studentIds: number[], { open = true } = {}) {
  const title = await fx.rollCallTitle("Taker test");
  const id = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds });
  if (!open) await rollCalls.save(staff, id);
  return { id, title };
}

const overviewIds = async (client: UserClient) => {
  const ids: number[] = [];
  for (let page = 1; ; page++) {
    const { rollCalls: list, hasNext } = await rollCalls.overview(client, { page });
    ids.push(...list.map((rc) => rc.id));
    if (!hasNext) return ids;
  }
};

describe("a Roll call taker", () => {
  test("lists every open Roll call, staff's included, and none saved by others", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const open = await staffRollCall([ada.id]);
    const saved = await staffRollCall([ada.id], { open: false });

    const ids = await overviewIds(taker);

    expect(ids).toContain(open.id);
    expect(ids).not.toContain(saved.id);
  });

  test("reads an open Roll call's students, marks, notes and Groups, but never a Block", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const group = await fx.group("Taker group", [ada.id]);
    const { present } = await fx.seededMarks();
    const { id, title } = await staffRollCall([ada.id, ben.id, takerStudentId]);
    await rollCalls.setMark(staff, id, ada.id, present.id);
    await rollCalls.setNote(staff, id, ben.id, "late bus");

    const seen = await rollCalls.read(taker, id);

    expect(seen).toMatchObject({ id, title: title.name, status: "open" });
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

  test("doesn't read a Roll call staff saved", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const { id } = await staffRollCall([ada.id], { open: false });

    expect(await rollCalls.read(taker, id)).toBeNull();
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
        { id: group.id, name: group.name, color: group.color, kind: "group" },
        { id: club.id, name: club.name, color: club.color, kind: "club" },
      ]),
    );
  });

  test("never gets the Report or a student's attendance history", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    await staffRollCall([ada.id, takerStudentId], { open: false });
    await staffRollCall([ada.id, takerStudentId]);
    const today = localDayKey(new Date());

    expect(await report.read(taker, { period: { from: today, to: today } })).toEqual([]);
    expect(await ofStudent(taker, ada.id)).toBeNull();
  });

  test("sees the open Roll calls on Home's Attendance tile, without starting one there", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const { id } = await staffRollCall([ada.id]);
    const viewer: User = { id: "x", email: "", fullName: "", role: "student", studentId: takerStudentId, rollCallTaker: true };

    const tile = await hubSummary(taker, i18n, viewer);

    expect(tile?.links?.map((l) => l.href)).toContain(`/attendance/${id}`);
    expect(tile?.links?.map((l) => l.href)).not.toContain("/attendance/new");
  });
});

describe("a plain Student account", () => {
  test("sees no Roll call, title, Group list or Attendance tile", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Plain");
    const { id } = await staffRollCall([ada.id]);

    expect(await overviewIds(plain)).not.toContain(id);
    expect(await rollCalls.read(plain, id)).toBeNull();
    expect((await lists.titles(plain)).map((x) => x.id)).not.toContain(title.id);
    expect(await rollCalls.groups(plain)).toEqual([]);
    const viewer: User = { id: "x", email: "", fullName: "", role: "student", studentId: ada.id, rollCallTaker: false };
    expect(await hubSummary(plain, i18n, viewer)).toBeNull();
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
});
