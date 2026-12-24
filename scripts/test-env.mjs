// Loads .env.test.local for the database, integration and e2e tests, and for `pnpm look`.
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

/** What an app server and its Users need to know of the stack. */
export const STACK_VARS = /** @type {const} */ (["TEST_SUPABASE_URL", "TEST_SUPABASE_PUBLISHABLE_KEY", "TEST_SUPABASE_SECRET_KEY"]);

/**
 * The environment for an app server on the local stack (`pnpm test:e2e`, `pnpm look`). Next takes the
 * environment over every .env file, so a server given all of these never talks to the hosted project.
 * Loads the connection details like `loadTestEnv`; throws without them, or when they aren't local.
 * @param {string} root
 */
export function localAppEnv(root) {
  loadTestEnv(root, STACK_VARS);
  const missing = STACK_VARS.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(`${missing.join(", ")} not set. Put them in .env.test.local (see README, "Integration tests").`);
  }
  const [url, publishableKey, secretKey] = STACK_VARS.map((name) => /** @type {string} */ (process.env[name]));
  const host = new URL(url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`TEST_SUPABASE_URL points at ${host}, not the local stack.`);
  }
  return {
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
    SUPABASE_SECRET_KEY: secretKey,
    // Web Push stays a no-op, and cron calls are rejected.
    VAPID_PUBLIC_KEY: "",
    VAPID_PRIVATE_KEY: "",
    VAPID_SUBJECT: "",
    CRON_SECRET: "",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}
