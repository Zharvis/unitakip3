#!/usr/bin/env node
// Checks that every migration added relative to a base sorts after the base's migrations
// (scripts/migration-order.mjs, docs/module-conventions.md "Migrations").
//
// Usage:
//   node scripts/check-migration-order.mjs --staged       staged additions against HEAD (pre-commit)
//   node scripts/check-migration-order.mjs <base> <head>  additions in <head> against <base> (CI)
// Exits 1 and lists the offending files when a check fails.

import { execFileSync } from "node:child_process";
import path from "node:path";
import { migrationOrderProblems } from "./migration-order.mjs";

const DIR = "supabase/migrations";
const args = process.argv.slice(2);
const staged = args.length === 1 && args[0] === "--staged";
if (!staged && args.length !== 2) {
  console.error("Usage: check-migration-order.mjs --staged | <base> <head>");
  process.exit(2);
}

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).split("\n").filter(Boolean);
const base = staged ? "HEAD" : args[0];
const existing = git("ls-tree", "--name-only", base, `${DIR}/`).map((f) => path.basename(f));
const added = git(
  "diff",
  "--name-only",
  "--no-renames",
  "--diff-filter=A",
  ...(staged ? ["--cached", base] : [base, args[1]]),
  "--",
  `${DIR}/`,
)
  .filter((f) => path.dirname(f) === DIR)
  .map((f) => path.basename(f));

const problems = migrationOrderProblems(existing, added);
if (problems.length > 0) {
  console.error("Migrations out of order (docs/module-conventions.md, \"Migrations\"):");
  for (const p of problems) console.error(`  ${p}`);
  console.error("Rename the new file; `pnpm db:new <id>_<what>` creates one with the next valid timestamp.");
  process.exit(1);
}
