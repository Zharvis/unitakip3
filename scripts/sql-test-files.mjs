// Which SQL test files `pnpm test:db` runs: `*.test.sql` at the top of the tests folder (the Core)
// and in one subfolder per Module (`supabase/tests/<module id>/`, ADR 0004).
// Paths are relative to the folder, Core files first, and `filter` matches anywhere in that path.

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * @param {string} testsDir
 * @param {string} [filter]
 * @returns {string[]}
 */
export function sqlTestFiles(testsDir, filter = "") {
  const entries = readdirSync(testsDir, { withFileTypes: true });
  const tests = (dir, names) => names.filter((f) => f.endsWith(".test.sql")).sort().map((f) => (dir ? `${dir}/${f}` : f));
  const core = tests("", entries.filter((e) => e.isFile()).map((e) => e.name));
  const modules = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
    .flatMap((dir) => tests(dir, readdirSync(path.join(testsDir, dir))));
  return [...core, ...modules].filter((f) => f.includes(filter));
}

/**
 * The catalogue of functions clients may call: the Core's file, which creates the table, then each
 * Module's.
 *
 * @param {string} testsDir
 * @returns {string[]}
 */
export function clientFunctionFiles(testsDir) {
  const name = "client_functions.sql";
  const modules = readdirSync(testsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(path.join(testsDir, e.name, name)))
    .map((e) => `${e.name}/${name}`)
    .sort();
  return [name, ...modules];
}
