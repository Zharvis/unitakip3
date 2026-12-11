#!/usr/bin/env node
// `pnpm db:reset`: rebuilds the LOCAL database from supabase/migrations and loads supabase/seed.sql.
//
// A guard around `supabase db reset`, which wipes whatever database it targets. pnpm passes extra
// arguments through to scripts, so `pnpm db:reset --remote` would otherwise reset production.
// This script accepts only the flags listed below and refuses everything else, and it checks that
// the running stack is local before it resets anything.
//
// Usage: pnpm db:reset [--no-seed]
// To reset a hosted database on purpose, call the Supabase CLI yourself; never through this script.

import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
// Keep the Supabase CLI pinned to match scripts/db-types.mjs and avoid unpinned `dlx` drift.
const SUPABASE = "supabase@3.2.0";
const ALLOWED = new Set(["--no-seed", "--debug"]);

const refused = process.argv.slice(2).filter((arg) => !ALLOWED.has(arg));
if (refused.length > 0) {
  console.error(`Refusing ${refused.join(" ")}: pnpm db:reset only resets the local database.`);
  console.error(`Allowed flags: ${[...ALLOWED].join(", ")}.`);
  process.exit(2);
}

const supabase = (args, opts = {}) =>
  spawnSync("pnpm", ["dlx", "--silent", SUPABASE, ...args], { cwd: root, encoding: "utf8", ...opts });

// The local stack must be running, and its database must be on this machine.
const status = supabase(["status", "-o", "json"]);
const json = status.status === 0 ? status.stdout.slice(status.stdout.indexOf("{")) : "";
let host;
try {
  host = json ? new URL(JSON.parse(json).DB_URL).hostname : undefined;
} catch {
  host = undefined;
}
if (!host) {
  console.error("The local Supabase stack isn't running. Start it with: pnpm db:start");
  process.exit(2);
}
if (host !== "127.0.0.1" && host !== "localhost") {
  console.error(`Refusing to reset: the stack's database is at ${host}, not on this machine.`);
  process.exit(2);
}

const reset = supabase(["db", "reset", ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(reset.status ?? 1);
