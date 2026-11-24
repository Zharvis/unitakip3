// Every audited table belongs to exactly one of the Core and the Modules (lib/history.ts, through
// the registry), checked against the local database's schema: a new audited table without a
// Module fails here. (Two claims on one table already fail when the registry loads.)
//
// The schema is read with psql over TEST_DATABASE_URL, as `pnpm test:db` does, since the API
// exposes no catalog.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import type { HistoryEntry } from "@/lib/history";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { history } from "@/modules/registry";
import en from "@/locales/en/messages.json";

/** One column of rows from a query, run as the database owner. */
function psql(sql: string): string[] {
  const envFile = path.resolve(import.meta.dirname, "..", ".env.test.local");
  if (!process.env.TEST_DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  // Through libpq's environment, so the password doesn't show up in the process list.
  const env = {
    ...process.env,
    PGHOST: decodeURIComponent(url.hostname),
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)) || "postgres",
  };
  const run = spawnSync("psql", ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], { env, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`psql failed: ${run.stderr || run.error}`);
  return run.stdout.split("\n").filter(Boolean);
}

describe("audited tables", () => {
  test("each belongs to the Core or a registered Module", () => {
    // A table is audited when one of its triggers writes to audit_log; the tables entries are
    // logged under (some triggers log under another name, e.g. Travel time) are claimed by name.
    const audited = psql(`
      select distinct c.relname
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_proc p on p.oid = t.tgfoid
      where n.nspname = 'public' and not t.tgisinternal and p.prosrc ~* 'insert\\s+into\\s+(public\\.)?audit_log'
      union
      select distinct table_name from public.audit_log
      order by 1`);
    expect(audited).toContain("students");
    const unclaimed = audited.filter((table) => history.moduleOf(table) === undefined);
    expect(unclaimed, "audited tables without a Module: claim each in its Module's (or the Core's) History describer").toEqual([]);
  });
});

describe("names", () => {
  const fx = setupFixtures();
  const i18n = createI18n(localeSettings("en"), en);
  const core = { student: (id: number) => `Student ${id}`, group: (id: number) => `Group ${id}` };

  test("each Module loads the names its entries mention, a deleted one by its fallback", async () => {
    const staff = await signIn(await fx.staff());
    const [hall, winter] = await Promise.all([fx.location("Hall"), fx.season("Winter")]);
    const gone = 2_000_000_000;
    const exception = { student_id: 1, starts_at: "2026-11-24T10:00:00Z", ends_at: "2026-11-24T11:00:00Z", location_id: hall.id };
    const entries: HistoryEntry[] = [
      { table: "student_exceptions", action: "insert", before: null, after: exception },
      { table: "schedules_settings", action: "update", before: { active_season_id: winter.id }, after: { active_season_id: gone } },
    ];

    const names = { ...(await history.names(staff, entries, i18n)), ...core };

    expect(history.summary("student_exceptions", exception, i18n, names)).toContain(hall.name);
    expect(history.value(i18n, names, "schedules_settings", "active_season_id", winter.id)).toBe(winter.name);
    expect(history.value(i18n, names, "schedules_settings", "active_season_id", gone)).toBe(`deleted #${gone}`);
  });
});
