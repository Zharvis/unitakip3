import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Moves Roll calls' start back in time. The database always starts a Roll call now, so this goes
 * around its triggers, over psql as for `pnpm test:db` (TEST_DATABASE_URL in .env.test.local).
 */
export function backdateRollCalls(startedAt: Record<number, string>) {
  const envFile = path.resolve(import.meta.dirname, "..", ".env.test.local");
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
