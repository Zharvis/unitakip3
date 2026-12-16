import { spawnSync } from "node:child_process";
import path from "node:path";
import { loadTestEnv } from "../scripts/test-env.mjs";

function updateRollCallTimestamps(column: "started_at" | "saved_at", timestamps: Record<number, string>) {
  const values = Object.entries(timestamps)
    .map(([id, at]) => `(${Number(id)}, '${new Date(at).toISOString()}'::timestamptz)`)
    .join(", ");
  psql(`update public.roll_calls rc set ${column} = v.at from (values ${values}) v(id, at) where rc.id = v.id;`);
}

/**
 * Moves Roll calls' start back in time. The database always starts a Roll call now, so this goes
 * around its triggers, over psql as for `pnpm test:db` (TEST_DATABASE_URL in .env.test.local).
 */
export function backdateRollCalls(startedAt: Record<number, string>) {
  updateRollCallTimestamps("started_at", startedAt);
}

/**
 * Moves Roll calls' `saved_at` timestamp back in time, bypassing `roll_call_lifecycle` so tests
 * can exercise the 1-hour Roll call taker expiry window.
 */
export function backdateSavedRollCalls(savedAt: Record<number, string>) {
  updateRollCallTimestamps("saved_at", savedAt);
}

/**
 * Inserts `count` saved Roll calls under `titleId`, one minute apart ending at `lastStartedAt`, each
 * with `studentId` given `markId`: in bulk and around the triggers, for reads past the row cap.
 */
export function seedSavedRollCalls({
  count,
  lastStartedAt,
  titleId,
  studentId,
  markId,
}: {
  count: number;
  lastStartedAt: string;
  titleId: number;
  studentId: number;
  markId: number;
}) {
  psql(`with title as (
      select facility_id from public.roll_call_titles where id = ${Number(titleId)}
    ), rc as (
      insert into public.roll_calls (facility_id, title_id, public_id, status, started_at, saved_at)
      select title.facility_id, ${Number(titleId)}, public.generate_public_id(), 'saved', '${new Date(lastStartedAt).toISOString()}'::timestamptz - make_interval(mins => g), now()
      from title, generate_series(0, ${Number(count) - 1}) g
      returning id, facility_id
    )
    insert into public.roll_call_students (facility_id, roll_call_id, student_id, mark_id)
    select facility_id, id, ${Number(studentId)}, ${Number(markId)} from rc;`);
}

/** Runs `sql` with triggers off (`session_replication_role = replica`). */
function psql(sql: string) {
  loadTestEnv(path.resolve(import.meta.dirname, ".."), ["TEST_DATABASE_URL"]);
  const url = new URL(process.env.TEST_DATABASE_URL!);
  const run = spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", `set session_replication_role = replica; ${sql}`], {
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
  if (run.status !== 0) throw new Error(`Seeding Roll calls failed: ${run.stderr || run.error}`);
}
