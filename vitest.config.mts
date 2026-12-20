import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Three projects. `unit` and `integration` run without a DOM; modules are tested through their interface.
// - ui (`pnpm test:ui`, also part of `pnpm test`): `**/*.test.tsx`, component tests in jsdom with
//   Testing Library. `test/ui-setup.ts` holds the jsdom stubs ui-sdk's popups need.
// - unit (`pnpm test`): pure-logic tests (`lib/**/*.test.ts`, `modules/**/*.test.ts`, `components/**/*.test.ts`,
//   `scripts/**/*.test.ts`) and the lint boundaries (`eslint.config.test.ts`). They need no database.
// - integration (`pnpm test:int`): `**/*.int.test.ts`, run against the local Supabase stack
//   (`pnpm db:start`) as real signed-in users, so RLS applies. Connection details come from
//   `.env.test.local`; `integration/global-setup.ts` checks them and the stack before any test runs.
//   Fixtures and sign-in helpers are in `integration/fixtures.ts`.
// The SQL side is tested by `pnpm test:db`.
// Server modules (`import "server-only"`) run in plain Node in both projects: the unit tests reach
// the Module registry, which imports each Module's server-only entry.
const alias = {
  "@": fileURLToPath(new URL(".", import.meta.url)),
  "server-only": fileURLToPath(new URL("integration/server-only.ts", import.meta.url)),
};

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
      {
        resolve: { alias },
        test: {
          name: "integration",
          environment: "node",
          include: ["**/*.int.test.ts"],
          exclude: ["node_modules/**", ".claude/**", ".next/**"],
          globalSetup: ["integration/global-setup.ts"],
          // Points the default admin client at the local stack and keeps VAPID unset.
          setupFiles: ["integration/setup-env.ts"],
          // Files share one database: run them one after another, with time for network calls.
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
