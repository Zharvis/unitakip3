#!/usr/bin/env node
// `pnpm db:types`: regenerates lib/database.types.ts from the LOCAL database.
//
// - The Supabase CLI is pinned: an unpinned `pnpm dlx supabase` picks up whatever was released
//   last, and a new major can change the output (v3 stopped formatting it).
// - The CLI's output is unformatted, so it is run through a pinned Prettier before it lands.
// - The types are written to a temporary file first: if generating fails, the committed file is
//   left as it was instead of being truncated.
//
// Never edit lib/database.types.ts by hand; the next run overwrites it. Where the generated types
// are too strict (the generator can't see triggers or which arguments accept null), adjust at the
// call site and say why.
//
// Usage: pnpm db:types

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const SUPABASE = "supabase@3.2.0";
const PRETTIER = "prettier@3.3.3";

const root = path.resolve(import.meta.dirname, "..");
const target = path.join(root, "lib", "database.types.ts");

if (process.argv.length > 2) {
  console.error(`pnpm db:types takes no arguments; it always reads the local database.`);
  process.exit(2);
}

const run = (args, opts = {}) =>
  spawnSync("pnpm", ["dlx", "--silent", ...args], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20, ...opts });

const gen = run([SUPABASE, "gen", "types", "typescript", "--schema", "public"]);
if (gen.status !== 0 || !gen.stdout.includes("export type Database")) {
  process.stderr.write(gen.stderr);
  console.error("Generating types failed; lib/database.types.ts is unchanged. Is the local stack running (pnpm db:start)?");
  process.exit(1);
}

const dir = mkdtempSync(path.join(tmpdir(), "db-types-"));
const tmp = path.join(dir, "database.types.ts");
writeFileSync(tmp, gen.stdout);
const fmt = run([PRETTIER, "--no-semi", "--write", tmp]);
if (fmt.status === 0) copyFileSync(tmp, target);
rmSync(dir, { recursive: true, force: true });
if (fmt.status !== 0) {
  process.stderr.write(fmt.stderr);
  console.error("Formatting failed; lib/database.types.ts is unchanged.");
  process.exit(1);
}
console.log("Wrote lib/database.types.ts");
