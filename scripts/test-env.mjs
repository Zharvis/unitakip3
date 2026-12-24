// Loads .env.test.local for the database, integration and e2e tests.
// A linked git worktree uses only the file `pnpm db:worktree` wrote for its own stack, never the main
// checkout's database (scripts/worktree-stack.mjs).

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { apiPort, dbPort, requireStack } from "./worktree-stack.mjs";

/**
 * Loads `.env.test.local` into `process.env` when any variable in `requiredVars` is unset. Variables
 * already set win over the file. Throws in a linked worktree without a stack of its own.
 * @param {string} root
 * @param {readonly string[]} requiredVars
 * @returns {string | null} the loaded file
 */
export function loadTestEnv(root, requiredVars) {
  if (requiredVars.every((name) => process.env[name])) return null;
  const own = requireStack(root);
  const envFile = path.join(root, ".env.test.local");
  if (own && !isEnvFileOf(own.stack, envFile)) {
    throw new Error("This worktree's .env.test.local is missing or isn't for its own Supabase stack. Write it with: pnpm db:worktree");
  }
  if (!existsSync(envFile)) return null;
  process.loadEnvFile(envFile);
  return envFile;
}

/**
 * Whether `envFile` points at `stack` (it may have been copied from the main checkout).
 * @param {import("./worktree-stack.mjs").Stack} stack
 * @param {string} envFile
 */
export function isEnvFileOf(stack, envFile) {
  if (!existsSync(envFile)) return false;
  const { TEST_DATABASE_URL, TEST_SUPABASE_URL } = parseEnv(readFileSync(envFile, "utf8"));
  const isLocal = (/** @type {string | undefined} */ value, /** @type {number} */ port) =>
    !!value && URL.canParse(value) && new URL(value).host === `127.0.0.1:${port}`;
  return isLocal(TEST_DATABASE_URL, dbPort(stack)) && isLocal(TEST_SUPABASE_URL, apiPort(stack));
}
