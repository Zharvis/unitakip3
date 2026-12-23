// End-to-end tests (`pnpm test:e2e`): a few main user workflows in a real browser, against a
// production build of the app talking to the local Supabase stack. See CODING_STANDARDS.md, "E2E
// tests", for what belongs here; everything else is tested by `pnpm test`, `test:int` and `test:db`.
//
// Connection details come from .env.test.local, as for the integration tests. The build gets them
// through the environment, which takes precedence over any .env.production.local, so the app under
// test never talks to the hosted project.
import { defineConfig, devices } from "@playwright/test";
import { loadTestEnv } from "./scripts/test-env.mjs";
import { e2ePort, linkedWorktree, ownStack } from "./scripts/worktree-stack.mjs";

const vars = ["TEST_SUPABASE_URL", "TEST_SUPABASE_PUBLISHABLE_KEY", "TEST_SUPABASE_SECRET_KEY"] as const;
loadTestEnv(__dirname, vars);
const missing = vars.filter((name) => !process.env[name]);
if (missing.length > 0) {
  throw new Error(`${missing.join(", ")} not set. Put them in .env.test.local (see README, "Integration tests").`);
}
// The tests create and delete Facilities and users: never against anything but the local stack.
const host = new URL(process.env.TEST_SUPABASE_URL!).hostname;
if (host !== "127.0.0.1" && host !== "localhost") {
  throw new Error(`TEST_SUPABASE_URL points at ${host}, not the local stack.`);
}

// Not 3000, so a running `pnpm dev` is left alone. A linked git worktree with its own stack has its own
// port too, so it can run next to the others.
const worktree = linkedWorktree(__dirname);
const stack = worktree && ownStack(worktree);
const PORT = stack ? e2ePort(stack) : 3100;
const ci = !!process.env.CI;

export default defineConfig({
  testDir: "e2e",
  // Each test has its own Facility, so they can run side by side.
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "tr-TR",
    timezoneId: "Europe/Berlin",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // The standalone server, run like the Dockerfile does: static and public files next to it.
    command: [
      "pnpm build",
      "cp -r .next/static .next/standalone/.next/",
      "cp -r public .next/standalone/",
      "node .next/standalone/server.js",
    ].join(" && "),
    // A path the proxy leaves alone: without a locale cookie, a page redirects to itself to set one.
    url: `http://localhost:${PORT}/manifest/tr`,
    // A local run reuses a server already on the port, so tests can be rerun without a new build. Not in
    // a linked worktree: the server could be another checkout's, writing to that checkout's database.
    reuseExistingServer: !ci && !worktree,
    timeout: 300_000,
    env: {
      PORT: String(PORT),
      // Not 127.0.0.1: the proxy's rewrites go to localhost, which the server then takes for another
      // host and answers with a redirect to the same page, again and again.
      HOSTNAME: "localhost",
      NEXT_PUBLIC_SUPABASE_URL: process.env.TEST_SUPABASE_URL!,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.TEST_SUPABASE_PUBLISHABLE_KEY!,
      SUPABASE_SECRET_KEY: process.env.TEST_SUPABASE_SECRET_KEY!,
      // Web Push stays a no-op, and cron calls are rejected.
      VAPID_PUBLIC_KEY: "",
      VAPID_PRIVATE_KEY: "",
      VAPID_SUBJECT: "",
      CRON_SECRET: "",
      // `pnpm typecheck` checks types; the build doesn't need to again.
      SKIP_TYPECHECK: "1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
