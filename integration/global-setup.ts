// Runs once before the integration tests (see vitest.config.mts). Reads the connection details
// from the environment or from .env.test.local (git-ignored; a linked git worktree uses its own
// stack, as for `pnpm test:db`), refuses anything but the local stack, checks that
// the stack is up, and hands the details to the tests (`inject("supabase")` in
// integration/fixtures.ts).
import path from "node:path";
import type { TestProject } from "vitest/node";
import { loadTestEnv } from "../scripts/test-env.mjs";

export type SupabaseTestEnv = { url: string; publishableKey: string; secretKey: string };

declare module "vitest" {
  export interface ProvidedContext {
    supabase: SupabaseTestEnv;
  }
}

const vars = {
  url: "TEST_SUPABASE_URL",
  publishableKey: "TEST_SUPABASE_PUBLISHABLE_KEY",
  secretKey: "TEST_SUPABASE_SECRET_KEY",
} as const;

const fail = (message: string): never => {
  // Exit like `pnpm test:db` does. Throwing would stop the run too, but vitest buries the message
  // under "No test files found" and a stack trace.
  console.error(`${message} (see README, "Integration tests")`);
  process.exit(2);
};

export default async function setup(project: TestProject) {
  try {
    loadTestEnv(path.resolve(import.meta.dirname, ".."), Object.values(vars));
  } catch (error) {
    fail((error as Error).message);
  }
  const missing = Object.values(vars).filter((name) => !process.env[name]);
  if (missing.length > 0) {
    fail(`${missing.join(", ")} not set. Put ${missing.length === 1 ? "it" : "them"} in .env.test.local.`);
  }
  const env = Object.fromEntries(
    Object.entries(vars).map(([key, name]) => [key, process.env[name]!]),
  ) as SupabaseTestEnv;

  // The tests create and delete users and Students: never against anything but the local stack.
  const host = new URL(env.url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    fail(`TEST_SUPABASE_URL points at ${host}, not the local stack.`);
  }

  const res = await fetch(new URL("/auth/v1/health", env.url), {
    headers: { apikey: env.publishableKey },
    signal: AbortSignal.timeout(5_000),
  }).catch(() => null);
  if (!res?.ok) {
    fail(`The local stack at ${env.url} isn't answering${res ? ` (${res.status})` : ""}. Start it with \`pnpm db:start\`.`);
  }

  project.provide("supabase", env);
}
