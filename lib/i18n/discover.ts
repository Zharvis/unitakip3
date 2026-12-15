// Build-time locale discovery, run from next.config.ts (Node only).
//
// Every folder in /locales that has a locale.json is a language. Its contents are inlined into
// the bundles as process.env.I18N_REGISTRY, so adding a language means adding a folder (and
// restarting `pnpm dev` / rebuilding) instead of editing code.

import fs from "node:fs";
import path from "node:path";
import { fallbackChainIn, type Registry, type RawLocaleConfig } from "./config";

const DATE_TOKENS = /^(?=.*\bD{1,2}\b)(?=.*\bM{1,2}\b)(?=.*\bYYYY\b)[DMY.\/\- ]+$/;
const TIME_FORMATS = ["HH:mm", "H:mm", "hh:mm a", "h:mm a"];

export function discoverLocales(dir = path.join(process.cwd(), "locales")): Registry {
  const read = (file: string) => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      throw new Error(`[i18n] Could not read ${path.relative(process.cwd(), file)}: ${(e as Error).message}`, { cause: e });
    }
  };

  const { defaultLocale } = read(path.join(dir, "config.json")) as { defaultLocale: string };
  const locales: Record<string, RawLocaleConfig> = {};

  // load.ts pulls this module into the server bundle, but under Next the registry is already inlined
  // (I18N_REGISTRY), so this never runs there. Without the ignore, Turbopack can't scope `dir`
  // and traces the whole project into the server output.
  for (const entry of fs.readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name, "locale.json");
    if (!entry.isDirectory() || !fs.existsSync(file)) continue;
    const code = entry.name;
    const where = `locales/${code}/locale.json`;

    try {
      Intl.getCanonicalLocales(code);
    } catch {
      throw new Error(`[i18n] "${code}" is not a valid BCP 47 language tag (folder names are locale codes, e.g. "de" or "pt-BR").`);
    }
    const raw = read(file) as RawLocaleConfig;
    if (typeof raw.name !== "string" || !raw.name) throw new Error(`[i18n] ${where}: "name" is required.`);
    if (raw.dir && raw.dir !== "ltr" && raw.dir !== "rtl") throw new Error(`[i18n] ${where}: "dir" must be "ltr" or "rtl".`);
    if (raw.dateFormat && !DATE_TOKENS.test(raw.dateFormat)) {
      throw new Error(`[i18n] ${where}: "dateFormat" must use DD (or D), MM (or M) and YYYY, separated by . / - or space.`);
    }
    if (raw.timeFormat && !TIME_FORMATS.includes(raw.timeFormat)) {
      throw new Error(`[i18n] ${where}: "timeFormat" must be one of ${TIME_FORMATS.join(", ")}.`);
    }
    if (raw.weekStart !== undefined && ![1, 2, 3, 4, 5, 6, 7].includes(raw.weekStart)) {
      throw new Error(`[i18n] ${where}: "weekStart" must be 1 (Monday) … 7 (Sunday).`);
    }
    locales[code] = raw;
  }

  if (!locales[defaultLocale]) {
    throw new Error(`[i18n] locales/config.json: defaultLocale "${defaultLocale}" has no locales/${defaultLocale}/locale.json.`);
  }
  for (const [code, raw] of Object.entries(locales)) {
    if (raw.fallback && !locales[raw.fallback]) {
      throw new Error(`[i18n] locales/${code}/locale.json: fallback "${raw.fallback}" doesn't exist.`);
    }
  }
  return { defaultLocale, locales };
}

/**
 * `errors.page` for every locale, each filled in along its fallback chain: the only messages
 * app/global-error.tsx shows. It replaces the root layout, so it has no I18nProvider; next.config.ts
 * inlines these (process.env.PAGE_ERROR_MESSAGES) instead of bundling every messages.json into it.
 */
export function discoverPageErrorMessages(
  registry: Registry = discoverLocales(),
  dir = path.join(process.cwd(), "locales"),
): Record<string, Record<string, string>> {
  const page = (code: string): Record<string, string> => {
    const file = path.join(dir, code, "messages.json");
    if (!fs.existsSync(file)) return {};
    return JSON.parse(fs.readFileSync(file, "utf8"))?.errors?.page ?? {};
  };
  return Object.fromEntries(
    Object.keys(registry.locales).map((code) => [
      code,
      Object.assign({}, ...fallbackChainIn(registry, code).reverse().map(page)),
    ]),
  );
}
