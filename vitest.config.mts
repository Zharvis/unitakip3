import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { defineConfig, type TestProjectInlineConfiguration } from "vitest/config";

// Three kinds of project. `unit` and `integration` run without a DOM; modules are tested through their interface.
// - ui (`pnpm test:ui`, also part of `pnpm test`): `**/*.test.tsx`, component tests in jsdom with
//   Testing Library. `test/ui-setup.ts` holds the jsdom stubs ui-sdk's popups need.
// - unit (`pnpm test`): pure-logic tests (`lib/**/*.test.ts`, `modules/**/*.test.ts`, `components/**/*.test.ts`,
//   `scripts/**/*.test.ts`) and the lint boundaries (`eslint.config.test.ts`). They need no database.
// - integration and integration-serial (`pnpm test:int`): `**/*.int.test.ts`, run against the local Supabase stack
//   (`pnpm db:start`) as real signed-in users, so RLS applies. Connection details come from
//   `.env.test.local`; `integration/global-setup.ts` checks them and the stack before any test runs.
//   Fixtures and sign-in helpers are in `integration/fixtures.ts`. Files share one database but each
//   has its own Facility, so they run side by side; the few in `serialFiles` run after them, alone.
// The SQL side is tested by `pnpm test:db`.
// Server modules (`import "server-only"`) run in plain Node in both projects: the unit tests reach
// the Module registry, which imports each Module's server-only entry.
const alias = {
  "@": fileURLToPath(new URL(".", import.meta.url)),
  "server-only": fileURLToPath(new URL("integration/server-only.ts", import.meta.url)),
};

/**
 * Integration test files that read or change what all Facilities share, so no other file may run
 * beside them. Add a file here only for that; anything in a Facility belongs in the file's own.
 */
const serialFiles = [
  // The cron pass claims every Facility's due Notifications and settles every expired Announcement's.
  "lib/guest-notifications.int.test.ts", // also swaps a table constraint (`allowGuestModule`)
  "lib/notification-sender.int.test.ts",
  "lib/notifications-cron.int.test.ts",
  "lib/scheduled-notifications.int.test.ts",
  // Reads the constraint `allowGuestModule` swaps.
  "modules/registry.int.test.ts",
  // Counts the System admins, who belong to no Facility: the last one can't be demoted.
  "lib/system.int.test.ts",
];

const integration = (test: TestProjectInlineConfiguration["test"]): TestProjectInlineConfiguration => ({
  resolve: { alias },
  test: {
    environment: "node",
    globalSetup: ["integration/global-setup.ts"],
    // Points the default admin client at the local stack and keeps VAPID unset.
    setupFiles: ["integration/setup-env.ts"],
    // Time for network calls.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    ...test,
  },
});

const notTests = ["node_modules/**", ".claude/**", ".next/**"];

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          environment: "node",
          include: ["lib/**/*.test.ts", "modules/**/*.test.ts", "components/**/*.test.ts", "scripts/**/*.test.ts", "eslint.config.test.ts"],
          exclude: ["**/*.int.test.ts"],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "ui",
          environment: "jsdom",
          include: ["components/**/*.test.tsx", "app/**/*.test.tsx", "modules/**/*.test.tsx"],
          setupFiles: ["test/ui-setup.ts"],
          css: false,
        },
      },
      integration({
        name: "integration",
        include: ["**/*.int.test.ts"],
        exclude: [...notTests, ...serialFiles],
        // The stack needs CPU too. On 4 cores a run takes 89 s with 2 workers and a third of the CPU
        // idle, 72 s with 3 and a fifth idle: 2 leaves room to work meanwhile. One on 2 cores.
        maxWorkers: Math.max(1, Math.min(2, availableParallelism() - 1)),
      }),
      integration({
        name: "integration-serial",
        include: serialFiles,
        exclude: notTests,
        fileParallelism: false,
        // After the `integration` project has finished.
        sequence: { groupOrder: 1 },
      }),
    ],
  },
});
