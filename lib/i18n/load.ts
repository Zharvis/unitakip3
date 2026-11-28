// Server/Node locale message loading, shared by lib/i18n/server.ts (Next.js request scope)
// and background Node callers like Web Push delivery (where I18N_REGISTRY may be unset in Vitest).
import {
  defaultLocale,
  fallbackChain,
  fallbackChainIn,
  isLocale,
  isLocaleIn,
  localeSettings,
  localeSettingsIn,
  locales,
  type LocaleSettings,
  type Registry,
} from "./config";
import { createI18n, type I18n, type Messages } from "./core";
import { discoverLocales } from "./discover";

/** locales/<code>/messages.json, or {} for locales that only override settings (e.g. a regional variant). */
async function readMessages(code: string): Promise<Messages> {
  try {
    return (await import(`../../locales/${code}/messages.json`)).default as Messages;
  } catch {
    return {};
  }
}

function deepMerge(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    out[k] = typeof v === "object" && typeof b === "object" ? deepMerge(b, v) : v;
  }
  return out;
}

/** Loads and merges messages along `chain` (most-specific first, default last). */
export async function loadMessagesForChain(chain: readonly string[]): Promise<Messages> {
  const layers = await Promise.all([...chain].reverse().map(readMessages));
  return layers.reduce(deepMerge, {});
}

let discoveredRegistry: Registry | null = null;
const localeI18nCache = new Map<string, Promise<I18n>>();

function getDiscoveredRegistry(): Registry {
  if (!discoveredRegistry) {
    discoveredRegistry = discoverLocales();
  }
  return discoveredRegistry;
}

/**
 * Checks whether `code` is a configured locale. Works in both the Next.js server runtime (using
 * `I18N_REGISTRY`) and plain Node/Vitest (discovering locales from disk via `discoverLocales()`).
 */
export function isSupportedLocale(code: string | undefined): code is string {
  if (locales.length > 0) return isLocale(code);
  return isLocaleIn(getDiscoveredRegistry(), code);
}

function resolveRuntimeLocale(code: string): { resolved: string; chain: string[]; settings: LocaleSettings } {
  if (locales.length > 0) {
    const resolved = isLocale(code) ? code : defaultLocale;
    return {
      resolved,
      chain: fallbackChain(resolved),
      settings: localeSettings(resolved),
    };
  }
  const reg = getDiscoveredRegistry();
  const resolved = isLocaleIn(reg, code) ? code : reg.defaultLocale;
  return {
    resolved,
    chain: fallbackChainIn(reg, resolved),
    settings: localeSettingsIn(reg, resolved),
  };
}

/**
 * Loads and caches an `I18n` instance for `code` (falling back to the default locale if unknown).
 * Works in both the Next.js server runtime (using `I18N_REGISTRY`) and plain Node/Vitest
 * (discovering locales from disk via `discoverLocales()`).
 */
export async function loadI18nForLocale(code: string): Promise<I18n> {
  const { resolved, chain, settings } = resolveRuntimeLocale(code);
  let cached = localeI18nCache.get(resolved);
  if (!cached) {
    cached = loadMessagesForChain(chain).then((messages) => createI18n(settings, messages));
    localeI18nCache.set(resolved, cached);
  }
  return cached;
}
