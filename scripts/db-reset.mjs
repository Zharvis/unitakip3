#!/usr/bin/env node
// `pnpm db:reset`: rebuilds the LOCAL database from supabase/migrations and loads supabase/seed.sql.
//
// A guard around `supabase db reset`, which wipes whatever database it targets. pnpm passes extra
// arguments through to scripts, so `pnpm db:reset --remote` would otherwise reset production.
// This script accepts only the flags listed below and refuses everything else, and it checks that
// the running stack is local before it resets anything. In a linked git worktree it resets that
// worktree's own stack, never the main checkout's (scripts/worktree-stack.mjs).
//
// Usage: pnpm db:reset [--no-seed]
// To reset a hosted database on purpose, call the Supabase CLI yourself; never through this script.

import path from "node:path";
import { databaseFiles, dbPort, localSupabase, recordApplied, requireStack } from "./worktree-stack.mjs";

const root = path.resolve(import.meta.dirname, "..");
const ALLOWED = new Set(["--no-seed", "--debug"]);

const refused = process.argv.slice(2).filter((arg) => !ALLOWED.has(arg));
if (refused.length > 0) {
  console.error(`Refusing ${refused.join(" ")}: pnpm db:reset only resets the local database.`);
  console.error(`Allowed flags: ${[...ALLOWED].join(", ")}.`);
  process.exit(2);
}

let own;
let supabase;
try {
  own = requireStack(root);
  supabase = localSupabase(root);
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

// The local stack must be running, and its database must be on this machine.
const status = supabase(["status", "-o", "json"]);
const json = status.status === 0 ? status.stdout.slice(status.stdout.indexOf("{")) : "";
let host;
let port;
try {
  ({ hostname: host, port } = json ? new URL(JSON.parse(json).DB_URL) : {});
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
if (own && Number(port) !== dbPort(own.stack)) {
  console.error(`Refusing to reset: the database on port ${port} isn't this worktree's own.`);
  process.exit(2);
}

const files = databaseFiles(root);
const reset = supabase(["db", "reset", ...process.argv.slice(2)], { stdio: "inherit" });
if (reset.status === 0) recordApplied(root, files);
process.exit(reset.status ?? 1);
