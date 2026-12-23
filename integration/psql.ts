import { spawnSync } from "node:child_process";
import path from "node:path";
import { loadTestEnv } from "../scripts/test-env.mjs";

/**
 * Runs `sql` as the database owner, over psql as for `pnpm test:db` (TEST_DATABASE_URL in
 * .env.test.local), and returns what it prints: rows by line, without headers. For what the API
 * can't do or show; everything else goes through a signed-in or the service-role client.
 */
export function psql(sql: string): string {
  loadTestEnv(path.resolve(import.meta.dirname, ".."), ["TEST_DATABASE_URL"]);
  const url = new URL(process.env.TEST_DATABASE_URL!);
  const run = spawnSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], {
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
  if (run.status !== 0) throw new Error(`psql failed: ${run.stderr || run.error}`);
  return run.stdout.trim();
}
