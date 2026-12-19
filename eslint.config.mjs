import { readdirSync } from "node:fs";
import path from "node:path";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// The Modules (ADR 0003, 0004) are the folders in modules/, so the registry and lint can't drift
// and nothing else lists them. A Module's code is modules/<id>/; its pages are its route group,
// app/**/(<id>)/**, under whatever URL segments.
const MODULE_IDS = readdirSync(path.join(import.meta.dirname, "modules"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const PAST_ENTRY = {
  group: ["@/modules/*/**"],
  message: "Import a Module through its entry (@/modules/<id>), not past it (ADR 0004).",
};

const restrict = (...patterns) => ({ rules: { "no-restricted-imports": ["error", { patterns }] } });

// The Module boundaries, checked by eslint.config.test.ts. Each block below replaces the rule's
// options of the one before it for the files it matches, so the most specific comes last.
const boundaries = [
  // The Core and any other code outside a Module (Core pages, the shells, the proxy) reads Modules
  // only through the registry.
  restrict({
    group: ["@/modules/*", "!@/modules/registry"],
    message: "Outside a Module, read Modules only through the registry (@/modules/registry, ADR 0004).",
  }),
  // Shared library code and shared components import no Module at all, the registry included.
  {
    files: ["lib/**", "components/**"],
    ...restrict({ group: ["@/modules", "@/modules/**"], message: "The Core may not import a Module (ADR 0004)." }),
  },
  // The registry, the one composition root, imports every Module's entry and manifest.
  { files: ["modules/registry.ts"], ...restrict({ ...PAST_ENTRY, group: [...PAST_ENTRY.group, "!@/modules/*/manifest"] }) },
  // A Module reads another Module only through its entry (its published read interface)…
  { files: ["modules/*/**/*"], ...restrict(PAST_ENTRY) },
  // …and uses its own internals, in its code and in its pages.
  ...MODULE_IDS.map((id) => ({
    files: [`modules/${id}/**`, `app/**/(${id})/**`],
    ...restrict({ ...PAST_ENTRY, group: [...PAST_ENTRY.group, `!@/modules/${id}/**`] }),
  })),
];

// Lists and name sorting follow the user's language through the I18n formatters (`f.list`,
// `f.compare` in lib/i18n), checked by eslint.config.test.ts. A collator fixed to one locale
// (`new Intl.Collator("en-US")`) stays allowed: it is for an order that must not change with the language.
const localeFormatting = {
  ignores: ["lib/i18n/**"],
  rules: {
    "no-restricted-syntax": [
      "error",
      {
        selector: "NewExpression[callee.object.name='Intl'][callee.property.name='ListFormat']",
        message: "Join items for display with f.list from the I18n (lib/i18n), not a new Intl.ListFormat.",
      },
      {
        selector: "NewExpression[callee.object.name='Intl'][callee.property.name='Collator'][arguments.0.type!='Literal']",
        message: "Sort names in the user's language with f.compare from the I18n (lib/i18n), not a new Intl.Collator.",
      },
    ],
  },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  ...boundaries,
  localeFormatting,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Claude Code worktrees (separate checkouts with their own builds).
    ".claude/**",
    // Agent skill support scripts (vendored browser tooling).
    ".agents/**",
    // Temporary Stryker sandbox copies (generated during mutation testing).
    "stryker-setup-*.js",
  ]),
]);

export default eslintConfig;
