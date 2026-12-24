import { psql } from "./psql";

function updateRollCallTimestamps(column: "started_at" | "saved_at", timestamps: Record<number, string>) {
  const values = Object.entries(timestamps)
    .map(([id, at]) => `(${Number(id)}, '${new Date(at).toISOString()}'::timestamptz)`)
    .join(", ");
  psqlWithoutTriggers(`update public.roll_calls rc set ${column} = v.at from (values ${values}) v(id, at) where rc.id = v.id;`);
}

/**
 * Moves Roll calls' start back in time. The database always starts a Roll call now, so this goes
 * around its triggers, over psql as for `pnpm test:db` (TEST_DATABASE_URL in .env.test.local).
 */
export function backdateRollCalls(startedAt: Record<number, string>) {
  updateRollCallTimestamps("started_at", startedAt);
}

/**
 * Inserts `count` saved Roll calls under `titleId`, one minute apart ending at `lastStartedAt`, each
 * with `studentId` given `markId`: in bulk and around the triggers, for reads past the row cap. The
 * tables are analyzed after it, as autovacuum would: until then the planner expects a Facility it has
 * no statistics on to have next to no rows, and a read of them all runs into the statement timeout.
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
  psqlWithoutTriggers(`with title as (
      select facility_id from public.roll_call_titles where id = ${Number(titleId)}
    ), rc as (
      insert into public.roll_calls (facility_id, title_id, public_id, status, started_at, saved_at)
      select title.facility_id, ${Number(titleId)}, public.generate_public_id(), 'saved', '${new Date(lastStartedAt).toISOString()}'::timestamptz - make_interval(mins => g), now()
      from title, generate_series(0, ${Number(count) - 1}) g
      returning id, facility_id
    )
    insert into public.roll_call_students (facility_id, roll_call_id, student_id, mark_id)
    select facility_id, id, ${Number(studentId)}, ${Number(markId)} from rc;
    analyze public.roll_calls, public.roll_call_students;`);
}

/** Runs `sql` with triggers off (`session_replication_role = replica`). */
function psqlWithoutTriggers(sql: string) {
  psql(`set session_replication_role = replica; ${sql}`);
}
