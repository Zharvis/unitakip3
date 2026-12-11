// The Roll call overview's filters and paging, against the local stack, signed in as staff. The
// stack is shared, so every test filters by a title of its own.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { OVERVIEW_PAGE_SIZE, type OverviewFilter } from "@/modules/attendance/overview-filter";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;
let studentId: number;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
  studentId = (await fx.student()).id;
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

const start = async (titleId: number) =>
  (await rollCalls.start(staff, t, { titleId, scope: { kind: "selection" }, studentIds: [studentId] })).id;

async function startSaved(titleId: number) {
  const id = await start(titleId);
  await rollCalls.save(staff, id);
  return id;
}

const ids = async (filter: Partial<OverviewFilter>) => (await rollCalls.overview(staff, filter)).rollCalls.map((r) => r.id);

describe("filtering by title", () => {
  test("lists exactly the title's Roll calls, also once the title is retired", async () => {
    const [mine, other] = await Promise.all([fx.rollCallTitle("Filtered"), fx.rollCallTitle("Other")]);
    const saved = await startSaved(mine.id);
    const open = await start(mine.id);
    await startSaved(other.id);
    await fx.db.from("roll_call_titles").update({ retired_at: new Date().toISOString() }).eq("id", mine.id);

    const page = await rollCalls.overview(staff, { titleId: mine.id });

    expect(page.rollCalls.map((r) => r.id)).toEqual([open, saved]);
    expect(page.rollCalls.map((r) => r.title)).toEqual([mine.name, mine.name]);
    expect(page.hasNext).toBe(false);
  });

  test("a retired mark still counts on an old Roll call", async () => {
    const [title, late] = await Promise.all([fx.rollCallTitle("Retired mark"), fx.rollCallMark("Late")]);
    const id = await start(title.id);
    await rollCalls.setMark(staff, id, studentId, late.id);
    await rollCalls.save(staff, id);
    await fx.db.from("roll_call_marks").update({ retired_at: new Date().toISOString() }).eq("id", late.id);

    const [row] = (await rollCalls.overview(staff, { titleId: title.id })).rollCalls;

    expect(row).toMatchObject({ id, total: 1, unmarked: 0, counts: { [late.id]: 1 } });
  });
});

describe("filtering by date range", () => {
  // 10 and 11 January 2026, Berlin time (UTC+1), with a Roll call just outside each end.
  const instants = {
    beforeFirstDay: "2026-01-09T22:59:00Z", // 9 January, 23:59
    firstDayStart: "2026-01-09T23:00:00Z", // 10 January, 00:00
    lastDayEnd: "2026-01-11T22:59:00Z", // 11 January, 23:59
    afterLastDay: "2026-01-11T23:00:00Z", // 12 January, 00:00
  };
  let title: number;
  let rc: Record<keyof typeof instants, number>;

  beforeAll(async () => {
    title = (await fx.rollCallTitle("Dated")).id;
    const keys = Object.keys(instants) as (keyof typeof instants)[];
    const created = await Promise.all(keys.map(() => startSaved(title)));
    rc = Object.fromEntries(keys.map((k, i) => [k, created[i]])) as typeof rc;
    backdate(Object.fromEntries(keys.map((k) => [rc[k], instants[k]])));
  });

  test("covers the first and the last day whole, on facility-time midnights", async () => {
    expect(await ids({ titleId: title, from: "2026-01-10", to: "2026-01-11" })).toEqual([rc.lastDayEnd, rc.firstDayStart]);
  });

  test("from a day on, with no end", async () => {
    expect(await ids({ titleId: title, from: "2026-01-11" })).toEqual([rc.afterLastDay, rc.lastDayEnd]);
  });

  test("up to a day, with no start", async () => {
    expect(await ids({ titleId: title, to: "2026-01-09" })).toEqual([rc.beforeFirstDay]);
  });

  test("a single day", async () => {
    expect(await ids({ titleId: title, from: "2026-01-10", to: "2026-01-10" })).toEqual([rc.firstDayStart]);
  });

  test("an open Roll call outside the range isn't pinned into it", async () => {
    const open = await start(title);
    expect(await ids({ titleId: title, from: "2026-01-10", to: "2026-01-10" })).not.toContain(open);
    expect((await ids({ titleId: title }))[0]).toBe(open);
    await rollCalls.save(staff, open);
  });
});

describe("paging", () => {
  test(`${OVERVIEW_PAGE_SIZE} per page, open Roll calls first and saved ones newest first, each Roll call once`, async () => {
    const title = (await fx.rollCallTitle("Paged")).id;
    const savedCount = OVERVIEW_PAGE_SIZE + 1;
    const saved = await Promise.all(Array.from({ length: savedCount }, () => startSaved(title)));
    const open = await Promise.all([start(title), start(title)]);
    // Saved ones a day apart, newest first by index; the open ones started before all of them.
    const day = 24 * 60 * 60 * 1000;
    const base = Date.parse("2026-06-01T10:00:00Z");
    backdate({
      ...Object.fromEntries(saved.map((id, i) => [id, new Date(base - i * day).toISOString()])),
      [open[0]]: "2025-01-02T10:00:00Z",
      [open[1]]: "2025-01-01T10:00:00Z",
    });

    const first = await rollCalls.overview(staff, { titleId: title });
    const second = await rollCalls.overview(staff, { titleId: title, page: 2 });
    const third = await rollCalls.overview(staff, { titleId: title, page: 3 });

    expect(first.rollCalls.map((r) => r.id)).toEqual([...open, ...saved.slice(0, OVERVIEW_PAGE_SIZE - 2)]);
    expect(first.hasNext).toBe(true);
    expect(second.rollCalls.map((r) => r.id)).toEqual(saved.slice(OVERVIEW_PAGE_SIZE - 2));
    expect(second.hasNext).toBe(false);
    expect(third).toEqual({ rollCalls: [], hasNext: false });
  });
});
