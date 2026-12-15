#!/usr/bin/env node
// `pnpm db:new <id>_<what>`: creates an empty migration in supabase/migrations/ named with the next
// valid timestamp, the day after the latest existing migration (scripts/migration-order.mjs). Use it
// instead of `supabase migration new`, whose real-time timestamp sorts before existing migrations.
//
// Usage: pnpm db:new attendance_roll_call_notes

import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { nextMigrationName } from "./migration-order.mjs";

const dir = path.resolve(import.meta.dirname, "..", "supabase", "migrations");
const args = process.argv.slice(2);
if (args.length !== 1) {
  console.error("Usage: pnpm db:new <id>_<what>   (e.g. pnpm db:new attendance_roll_call_notes)");
  process.exit(2);
}

let file;
try {
  file = nextMigrationName(readdirSync(dir), args[0]);
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
writeFileSync(path.join(dir, file), "", { flag: "wx" });
console.log(`Created supabase/migrations/${file}`);
