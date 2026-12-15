// Migration order (docs/module-conventions.md, "Migrations"). `supabase db push` refuses a migration
// whose timestamp sorts before one the hosted database already ran, and existing files are never
// renamed, so a new migration must sort after every migration already on the base branch.
// The timestamps are synthetic (one day apart, ahead of the real date): a file named with the real
// time, as `supabase migration new` does, sorts too early. Used by `pnpm db:new`, the pre-commit
// hook and CI through `scripts/check-migration-order.mjs`.

const MIGRATION = /^(\d{14})_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$/;
const NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;

const timestamp = (file) => file.slice(0, 14);
const latestTimestamp = (existing) =>
  existing.filter((f) => f.endsWith(".sql")).map(timestamp).sort().at(-1) ?? "";

/**
 * Problems with the migrations `added` on top of the ones the base already has (`existing`):
 * a name not of the form `<14-digit timestamp>_<snake_case>.sql`, a timestamp that does not sort
 * strictly after the latest existing one, or a timestamp two added files share.
 * @param {string[]} existing file names on the base
 * @param {string[]} added file names new relative to the base
 * @returns {string[]}
 */
export function migrationOrderProblems(existing, added) {
  const latest = latestTimestamp(existing);
  const seen = new Map();
  const problems = [];
  for (const file of added) {
    if (!MIGRATION.test(file)) {
      problems.push(`${file}: not named <timestamp>_<id>_<what>.sql (14-digit timestamp, lowercase snake_case)`);
      continue;
    }
    const ts = timestamp(file);
    if (ts <= latest) {
      problems.push(`${file}: timestamp ${ts} does not sort after the latest existing migration (${latest})`);
    } else if (seen.has(ts)) {
      problems.push(`${file}: timestamp ${ts} is also used by ${seen.get(ts)}`);
    }
    seen.set(ts, file);
  }
  return problems;
}

/**
 * The file name for a new migration `<id>_<what>`: the day after the latest existing migration,
 * at 00:00:00, like the existing files.
 * @param {string[]} existing file names in the migrations folder
 * @param {string} name `<id>_<what>` in lowercase snake_case
 * @returns {string}
 */
export function nextMigrationName(existing, name) {
  if (!NAME.test(name)) {
    throw new Error(`"${name}" is not <id>_<what> in lowercase snake_case, e.g. attendance_roll_call_notes`);
  }
  const latest = latestTimestamp(existing);
  if (!latest) throw new Error("No existing migration to follow");
  const day = new Date(Date.UTC(+latest.slice(0, 4), +latest.slice(4, 6) - 1, +latest.slice(6, 8) + 1));
  return `${day.toISOString().slice(0, 10).replaceAll("-", "")}000000_${name}.sql`;
}
