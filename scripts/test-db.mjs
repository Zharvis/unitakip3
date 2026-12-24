#!/usr/bin/env node
// Runs the SQL tests in supabase/tests/*.test.sql (the Core) and supabase/tests/<module id>/*.test.sql
// (one subfolder per Module, ADR 0004) against the database in TEST_DATABASE_URL.
//
// Each file runs in its own psql session inside one transaction that always rolls back:
// - the runner wraps it in `begin; … rollback;`, and on an error psql stops and disconnects,
//   which rolls back too;
// - a deferred constraint trigger raises at COMMIT, so a test that commits fails instead;
// - a test that ends the transaction early fails at the end, because the guard (created inside
//   the transaction) is gone. psql runs with AUTOCOMMIT off, so whatever the test did after that
//   sits in a new transaction, which is dropped with the connection.
// The run stops at the first failing file and exits non-zero; with --keep-going it runs every file
// and lists the failed ones at the end.
//
// Usage: pnpm test:db [--keep-going] [path-filter]   (e.g. `pnpm test:db schedules/`)
// The connection string comes from the environment or from .env.test.local (git-ignored; a linked
// git worktree uses its own stack, see scripts/worktree-stack.mjs).

import { spawnSync } from "node:child_process";
import path from "node:path";
import { clientFunctionFiles, sqlTestFiles } from "./sql-test-files.mjs";
import { loadTestEnv } from "./test-env.mjs";

const root = path.resolve(import.meta.dirname, "..");
const testsDir = path.join(root, "supabase", "tests");

try {
  loadTestEnv(root, ["TEST_DATABASE_URL"]);
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
if (!process.env.TEST_DATABASE_URL) {
  console.error('TEST_DATABASE_URL is not set. Put it in .env.test.local (see README, "Database tests").');
  process.exit(2);
}

// Production is live: run against the local stack (pnpm db:start) unless explicitly told otherwise.
const testHost = new URL(process.env.TEST_DATABASE_URL).hostname;
if (testHost !== "127.0.0.1" && testHost !== "localhost" && process.env.TEST_DB_ALLOW_REMOTE !== "1") {
  console.error(`TEST_DATABASE_URL points at ${testHost}, not the local stack. Set TEST_DB_ALLOW_REMOTE=1 to run there anyway.`);
  process.exit(2);
}

// Hand the connection to psql through libpq's environment variables, so the password doesn't
// show up in the process list.
function connectionEnv(connectionString) {
  const url = new URL(connectionString);
  const env = {
    PGHOST: decodeURIComponent(url.hostname),
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)) || "postgres",
  };
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode) env.PGSSLMODE = sslmode;
  return env;
}

const args = process.argv.slice(2);
const keepGoing = args.includes("--keep-going");
const filter = args.find((a) => !a.startsWith("--")) ?? "";
const files = sqlTestFiles(testsDir, filter);
if (files.length === 0) {
  console.error(`No test files in supabase/tests match "${filter}".`);
  process.exit(2);
}

const failed = [];
const include = (file) => `\\i '${path.join(testsDir, file).replaceAll("'", "''")}'`;

for (const file of files) {
  const script = [
    "\\set ON_ERROR_STOP on",
    "\\set AUTOCOMMIT off",
    "set client_min_messages = warning;",
    "begin;",
    "create function pg_temp.refuse_commit() returns trigger language plpgsql as $$",
    "  begin raise exception 'Test files must not commit: the runner always rolls back.'; end $$;",
    "create temp table harness_guard (id int);",
    "create constraint trigger refuse_commit after insert on pg_temp.harness_guard",
    "  deferrable initially deferred for each row execute function pg_temp.refuse_commit();",
    "insert into pg_temp.harness_guard values (1);",
    include("helpers.sql"),
    ...clientFunctionFiles(testsDir).map(include),
    include(file),
    "reset role;",
    "do $$ begin if to_regclass('pg_temp.harness_guard') is null then",
    "  raise exception 'Test files must not end the transaction: the runner always rolls back.';",
    "end if; end $$;",
    "rollback;",
  ].join("\n");

  const result = spawnSync("psql", ["--no-psqlrc", "--quiet", "--tuples-only", "--no-align"], {
    input: script,
    encoding: "utf8",
    env: { ...process.env, ...connectionEnv(process.env.TEST_DATABASE_URL) },
  });
  if (result.error) {
    console.error(
      result.error.code === "ENOENT"
        ? 'psql not found. Install the PostgreSQL client (see README, "Database tests").'
        : result.error.message,
    );
    process.exit(2);
  }
  if (result.status !== 0) {
    console.error(`✗ ${file}\n`);
    console.error((result.stderr || result.stdout).trim());
    if (!keepGoing) process.exit(1);
    failed.push(file);
    continue;
  }
  console.log(`✓ ${file}`);
}

if (failed.length > 0) {
  console.error(`\n${failed.length} of ${files.length} test files failed:\n${failed.map((f) => `  ✗ ${f}`).join("\n")}`);
  process.exit(1);
}
console.log(`\n${files.length} test file${files.length === 1 ? "" : "s"} passed.`);
