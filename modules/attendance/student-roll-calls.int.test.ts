// One student's Roll calls (the per-student page), against the local stack, signed in as staff.
// The stack is shared, so every test uses students of its own.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as rollCalls from "@/modules/attendance/roll-calls";
import * as report from "@/modules/attendance/report";
import { ofStudent, savedCounts } from "@/modules/attendance/student-roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
});

/**
 * Moves Roll calls' start back in time. The database always starts a Roll call now, so this goes
 * around its triggers, over psql as for `pnpm test:db` (TEST_DATABASE_URL in .env.test.local).
 */
function backdate(startedAt: Record<number, string>) {
  const envFile = path.resolve(import.meta.dirname, "../..", ".env.test.local");
  if (!process.env.TEST_DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  const url = new URL(process.env.TEST_DATABASE_URL!);
  const values = Object.entries(startedAt)
    .map(([id, at]) => `(${Number(id)}, '${new Date(at).toISOString()}'::timestamptz)`)
    .join(", ");
  const sql = `set session_replication_role = replica;
    update public.roll_calls rc set started_at = v.at from (values ${values}) v(id, at) where rc.id = v.id;`;
  const run = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", sql], {
    encoding: "utf8",
    env: {
      ...process.env,
      PGHOST: url.hostname,
      PGPORT: url.port || "5432",
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: url.pathname.slice(1) || "postgres",
    },
  });
  if (run.status !== 0) throw new Error(`Backdating Roll calls failed: ${run.stderr || run.error}`);
}

const start = (titleId: number, studentIds: number[]) => rollCalls.start(staff, t, { titleId, scope: { kind: "selection" }, studentIds });

describe("a student's Roll calls", () => {
  test("lists exactly the Roll calls the student was in, newest first, open ones as open", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const evening = await fx.rollCallTitle("Evening");
    const { present, absent } = await fx.seededMarks();

    const first = await start(evening.id, [ada.id, ben.id]);
    await rollCalls.setMark(staff, first, ada.id, absent.id);
    await rollCalls.setNote(staff, first, ada.id, "  at the doctor ");
    await rollCalls.save(staff, first);
    await start(evening.id, [ben.id]); // Ada isn't in this one
    const third = await start(evening.id, [ada.id]);
    await rollCalls.setMark(staff, third, ada.id, present.id);

    const page = await ofStudent(staff, ada.id);

    expect(page?.student).toEqual({ id: ada.id, firstName: ada.first_name, lastName: ada.last_name, isActive: true });
    expect(page?.rollCalls.map((r) => r.rollCallId)).toEqual([third, first]);
    const [open, saved] = page!.rollCalls;
    expect(open).toMatchObject({ title: evening.name, status: "open", mark: { id: present.id, key: "present", name: present.name, code: "p", color: present.color }, note: null });
    expect(saved).toMatchObject({ title: evening.name, status: "saved", mark: { id: absent.id, name: absent.name }, note: "at the doctor" });
    expect(Date.parse(open.startedAt)).toBeGreaterThan(Date.parse(saved.startedAt));
  });

  test("an unmarked row reads as unmarked, with the Block the board gave at the start", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const facility = await fx.systemLocation("facility");
    const title = await fx.rollCallTitle("Fire drill");
    const id = await start(title.id, [ada.id]);

    const [entry] = (await ofStudent(staff, ada.id))!.rollCalls;

    expect(entry).toMatchObject({ rollCallId: id, mark: null, note: null });
    expect(entry.block).toEqual({ label: facility.name, source: "default", detail: null, location: { name: facility.name, color: facility.color } });
  });

  test("retired titles and marks still read by their names", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Outing");
    const late = await fx.rollCallMark("Late");
    const id = await start(title.id, [ada.id]);
    await rollCalls.setMark(staff, id, ada.id, late.id);
    await rollCalls.save(staff, id);
    const retiredAt = new Date().toISOString();
    await fx.db.from("roll_call_titles").update({ retired_at: retiredAt }).eq("id", title.id);
    await fx.db.from("roll_call_marks").update({ retired_at: retiredAt }).eq("id", late.id);

    const [entry] = (await ofStudent(staff, ada.id))!.rollCalls;

    expect(entry).toMatchObject({ title: title.name, mark: { id: late.id, name: late.name, code: late.code, color: late.color } });
  });

  test("works for an inactive Student, who keeps their Roll calls", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Evening");
    const id = await start(title.id, [ada.id]);
    await rollCalls.save(staff, id);
    await fx.db.from("students").update({ is_active: false }).eq("id", ada.id);

    const page = await ofStudent(staff, ada.id);

    expect(page?.student.isActive).toBe(false);
    expect(page?.rollCalls.map((r) => r.rollCallId)).toEqual([id]);
  });

  test("a student in no Roll call gets an empty list; an unknown one gets none", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    expect((await ofStudent(staff, ada.id))?.rollCalls).toEqual([]);
    await fx.db.from("students").delete().eq("id", ada.id);
    expect(await ofStudent(staff, ada.id)).toBeNull();
  });

  test("a Student account reads nothing", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Evening");
    await start(title.id, [ada.id]);
    const account = await signIn(await fx.studentAccount(ada.id));

    expect((await ofStudent(account, ada.id))?.rollCalls ?? []).toEqual([]);
  });

  test("includes an untitled open Roll call with null title", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const id = await rollCalls.start(staff, t, { titleId: null, scope: { kind: "everyone" }, studentIds: [ada.id] });

    const page = await ofStudent(staff, ada.id);
    expect(page?.rollCalls).toEqual([
      expect.objectContaining({ rollCallId: id, title: null, status: "open" }),
    ]);
  });
});

describe("a student's Roll calls in a period", () => {
  test("only the Roll calls started in the period, by facility-local day (Europe/Berlin)", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Evening");
    const before = await start(title.id, [ada.id]);
    const first = await start(title.id, [ada.id]);
    const last = await start(title.id, [ada.id]);
    const after = await start(title.id, [ada.id]);
    backdate({
      [before]: "2026-02-28T22:59:00Z", // 23:59 on Feb 28 in Berlin
      [first]: "2026-02-28T23:00:00Z", // midnight on Mar 1 in Berlin
      [last]: "2026-03-31T21:59:00Z", // 23:59 on Mar 31 in Berlin (summer time)
      [after]: "2026-03-31T22:00:00Z", // midnight on Apr 1 in Berlin
    });

    const page = await ofStudent(staff, ada.id, { period: { from: "2026-03-01", to: "2026-03-31" } });

    expect(page?.rollCalls.map((r) => r.rollCallId)).toEqual([last, first]);
  });

  test("without a period, every Roll call stays in the list", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Evening");
    const old = await start(title.id, [ada.id]);
    const recent = await start(title.id, [ada.id]);
    backdate({ [old]: "2020-01-15T12:00:00Z" });

    const page = await ofStudent(staff, ada.id, {});

    expect(page?.rollCalls.map((r) => r.rollCallId)).toEqual([recent, old]);
  });

  test("its mark counts are the Report's row for the same period and title: saved Roll calls only", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const title = await fx.rollCallTitle("Evening");
    const { present, absent } = await fx.seededMarks();
    const marked = async (markId: number | null, save: boolean) => {
      const id = await start(title.id, [ada.id]);
      if (markId !== null) await rollCalls.setMark(staff, id, ada.id, markId);
      if (save) await rollCalls.save(staff, id);
      return id;
    };
    await marked(present.id, true);
    await marked(present.id, true);
    await marked(absent.id, true);
    await marked(null, true);
    await marked(absent.id, false); // still open: not in the Report
    const outside = await marked(absent.id, true);
    backdate({ [outside]: "2020-01-15T12:00:00Z" });
    const period = { from: "2026-01-01", to: "2099-12-31" };

    const page = await ofStudent(staff, ada.id, { period, titleId: title.id });
    const row = (await report.read(staff, { period, titleId: title.id })).find((r) => r.studentId === ada.id);

    expect(savedCounts(page!.rollCalls)).toEqual({ [present.id]: 2, [absent.id]: 1 });
    expect(savedCounts(page!.rollCalls)).toEqual(row?.counts);
  });

  test("with a title, only the Roll calls under it", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const [evening, outing] = await Promise.all([fx.rollCallTitle("Evening"), fx.rollCallTitle("Outing")]);
    const kept = await start(evening.id, [ada.id]);
    await start(outing.id, [ada.id]);

    const page = await ofStudent(staff, ada.id, { titleId: evening.id });

    expect(page?.rollCalls.map((r) => r.rollCallId)).toEqual([kept]);
  });
});
