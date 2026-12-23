// The Cells every staff Attendance rate is counted from (`rateCells`) against the local stack:
// only saved Roll calls started on the period's facility-local days count (Europe/Berlin bounds),
// the title and student filters, long student lists, reads past the API's row cap, and the staff
// check.
// The tests share one Facility, so each test looks at Roll calls of its own students.
import { beforeAll, describe, expect, test } from "vitest";
import { backdateRollCalls, seedSavedRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey, localToDate } from "@/lib/time";
import * as lists from "@/modules/attendance/lists";
import { rateCells } from "@/modules/attendance/rate-cells";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;
let marks: Awaited<ReturnType<typeof fx.seededMarks>>;

beforeAll(async () => {
  [staff, marks] = await Promise.all([fx.staff().then(signIn), fx.seededMarks()]);
});

/** Takes a Roll call under `titleId`: each student with their mark (null for unmarked), saved unless `open`. */
async function take(client: UserClient, titleId: number, marked: [studentId: number, markId: number | null][], { open = false } = {}) {
  const { id } = await rollCalls.start(client, t, { titleId, scope: { kind: "selection" }, studentIds: marked.map(([s]) => s) });
  for (const [studentId, markId] of marked) if (markId !== null) await rollCalls.setMark(client, id, studentId, markId);
  if (!open) await rollCalls.save(client, id);
  return id;
}

const title = async () => (await fx.rollCallTitle("Rate cells")).id;

describe("rateCells", () => {
  // March 2095 in Berlin (CET until the last Sunday): [Mar 1 00:00, Apr 1 00:00) local.
  const period = { from: "2095-03-01", to: "2095-03-31" };
  let ada: { id: number };
  let titleId: number;
  let otherTitleId: number;
  let ids: Record<"open" | "before" | "first" | "last" | "after" | "otherTitle", number>;
  const startedAt = {
    open: localToDate("2095-03-10T12:00").toISOString(),
    before: localToDate("2095-02-28T23:59").toISOString(),
    first: localToDate("2095-03-01T00:00").toISOString(),
    last: localToDate("2095-03-31T23:59").toISOString(),
    after: localToDate("2095-04-01T00:00").toISOString(),
    otherTitle: localToDate("2095-03-15T12:00").toISOString(),
  };

  beforeAll(async () => {
    ada = await fx.student({ firstName: "Ada" });
    [titleId, otherTitleId] = await Promise.all([title(), title()]);
    ids = {
      open: await take(staff, titleId, [[ada.id, marks.present.id]], { open: true }),
      before: await take(staff, titleId, [[ada.id, marks.absent.id]]),
      first: await take(staff, titleId, [[ada.id, marks.present.id]]),
      last: await take(staff, titleId, [[ada.id, null]]),
      after: await take(staff, titleId, [[ada.id, marks.absent.id]]),
      otherTitle: await take(staff, otherTitleId, [[ada.id, marks.excused.id]]),
    };
    backdateRollCalls(Object.fromEntries(Object.entries(ids).map(([k, id]) => [id, startedAt[k as keyof typeof ids]])));
  });

  /** A long list of ids, past one `in` filter's chunk, with Ada's last. */
  const manyIds = () => [...Array.from({ length: 450 }, (_, i) => -1 - i), ada.id];

  test.each<{ label: string; titleOf?: () => number; studentIds?: () => number[]; expected: () => [key: keyof typeof ids, markId: number | null][] }>([
    {
      label: "keeps saved Roll calls started on the period's facility-local days, of every title, oldest first",
      expected: () => [["first", marks.present.id], ["otherTitle", marks.excused.id], ["last", null]],
    },
    {
      label: "narrows to one Roll call title",
      titleOf: () => titleId,
      expected: () => [["first", marks.present.id], ["last", null]],
    },
    {
      label: "reads a student list longer than one chunk",
      studentIds: manyIds,
      expected: () => [["first", marks.present.id], ["otherTitle", marks.excused.id], ["last", null]],
    },
  ])("$label", async ({ titleOf, studentIds = () => [ada.id], expected }) => {
    const loaded = (await rateCells(staff, period, { titleId: titleOf?.() ?? null, studentIds: studentIds() }))!;

    expect(loaded.rollCalls.map((rc) => rc.id)).toEqual(expected().map(([key]) => ids[key]));
    expect(loaded.cells).toEqual(
      expect.arrayContaining(expected().map(([key, markId]) => ({ studentId: ada.id, rollCallId: ids[key], markId, startedAt: expect.any(String) }))),
    );
    expect(loaded.cells).toHaveLength(expected().length);
    // Each Cell is dated by its Roll call's start.
    for (const cell of loaded.cells) expect(Date.parse(cell.startedAt)).toBe(Date.parse(loaded.rollCalls.find((rc) => rc.id === cell.rollCallId)!.startedAt));
  });

  test("reads every Roll call and every Cell past the API's row cap", async () => {
    const ben = await fx.student({ firstName: "Ben" });
    const many = await title();
    seedSavedRollCalls({ count: 1001, lastStartedAt: localToDate("2095-05-20T12:00").toISOString(), titleId: many, studentId: ben.id, markId: marks.present.id });

    for (const filter of [{ titleId: many }, { studentIds: [ben.id] }]) {
      const loaded = (await rateCells(staff, { from: "2095-05-01", to: "2095-05-31" }, filter))!;
      expect(loaded.rollCalls).toHaveLength(1001);
      expect(new Set(loaded.cells.map((c) => c.rollCallId)).size).toBe(1001);
      expect(loaded.cells.every((c) => c.studentId === ben.id && c.markId === marks.present.id)).toBe(true);
    }
  });

  test("hands staff the current Rate band levels and every Mark weight with the Cells", async () => {
    const loaded = (await rateCells(staff, period, { studentIds: [ada.id] }))!;
    expect(loaded.levels).toEqual(await lists.rateLevels(staff));
    expect(loaded.marks).toEqual(await lists.weightedMarks(staff));
  });

  test("is null for a Student account, a pending user and a Roll call taker who can read their own Roll call", async () => {
    const [cem, dan] = await Promise.all([fx.student(), fx.student()]);
    const today = localDayKey(new Date());
    const taker = await signIn(await fx.rollCallTaker(dan.id));
    const own = await take(taker, await title(), [[cem.id, marks.present.id], [dan.id, marks.present.id]]);
    // Under RLS the taker reads their own saved Roll call's rows, so only the staff check keeps them out.
    expect((await taker.from("roll_call_students").select("id").eq("roll_call_id", own)).data).not.toEqual([]);

    for (const client of [await signIn(await fx.studentAccount(cem.id)), await signIn(await fx.pendingUser()), taker]) {
      expect(await rateCells(client, { from: today, to: today }, { studentIds: [cem.id, dan.id] })).toBeNull();
    }
  });
});
