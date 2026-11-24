import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// The Modules (ADR 0003, 0004) and the route segments under app/ whose pages belong to each:
// a Module's pages may use its internals; every other page goes through its entry.
const MODULES = [
  {
    id: "schedules",
    routes: ["board", "students", "groups", "clubs", "exceptions", "locations", "submissions", "me/week"],
  },
];

const PAST_ENTRY = {
  group: ["@/modules/*/**"],
  message: "Import a Module through its entry (@/modules/<id>), not past it (ADR 0004).",
};

// The Module boundaries, checked by eslint.config.test.ts. Each block below replaces the rule's
// options of the one before it for the files it matches, so the most specific comes last.
const boundaries = [
  // Outside a Module, nothing imports past its entry.
  { rules: { "no-restricted-imports": ["error", { patterns: [PAST_ENTRY] }] } },
  // The Core (shared library code and shared components) imports no Module at all.
  {
    files: ["lib/**", "components/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["@/modules", "@/modules/**"], message: "The Core may not import a Module (ADR 0004)." }] },
      ],
    },
  },
  // The registry, the one composition root, imports every Module's manifest besides its entry.
  {
    files: ["modules/registry.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ ...PAST_ENTRY, group: [...PAST_ENTRY.group, "!@/modules/*/manifest"] }] },
      ],
    },
  },
  // A Module, in its code and its pages, uses its own internals.
  ...MODULES.map(({ id, routes }) => ({
    files: [`modules/${id}/**`, ...routes.map((segment) => `app/**/${segment}/**`)],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ ...PAST_ENTRY, group: [...PAST_ENTRY.group, `!@/modules/${id}/**`] }] },
      ],
    },
  })),
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  ...boundaries,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Claude Code worktrees (separate checkouts with their own builds).
    ".claude/**",
  ]),
]);

export default eslintConfig;
