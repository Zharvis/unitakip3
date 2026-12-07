// Locale registry, shared by the proxy, Server Components and Client Components.
// The data comes from /locales (see lib/i18n/discover.ts), inlined at build time.

/** locales/<code>/locale.json. Every field but `name` is optional and falls back along the chain. */
export type RawLocaleConfig = {
  /** Shown in the language picker, in the language itself (e.g. "Deutsch"). */
  name: string;
  /** Locale to take missing messages and settings from. Defaults to the default locale. */
  fallback?: string;
  dir?: "ltr" | "rtl";
  /** Date display/input pattern: DD (or D), MM (or M), YYYY and separators, e.g. "DD.MM.YYYY". */
  dateFormat?: string;
  /** Shown in empty date fields. Defaults to dateFormat (e.g. "TT.MM.JJJJ" for German). */
  datePlaceholder?: string;
  /** "HH:mm" | "H:mm" (24h) or "hh:mm a" | "h:mm a" (12h). */
  timeFormat?: string;
  timePlaceholder?: string;
  /** AM/PM labels for 12h formats. Defaults to the language's own (from Intl). */
  dayPeriods?: [string, string];
  /** First day of the week in plan grids: 1 = Monday … 7 = Sunday. */
  weekStart?: number;
  /** The "Weekdays" shortcut in the plan editor (1 = Monday … 7 = Sunday). */
  workdays?: number[];
  /** Override weekday names (Monday first) if the runtime's Intl data is lacking. */
  weekdayNames?: { short?: string[]; long?: string[] };
  /** Override long month names (January first) if the runtime's Intl data is lacking. */
  monthNames?: string[];
};

export type LocaleSettings = Required<Omit<RawLocaleConfig, "fallback" | "dayPeriods" | "weekdayNames" | "monthNames">> &
  Pick<RawLocaleConfig, "dayPeriods" | "weekdayNames" | "monthNames"> & { code: string };

export type Registry = { defaultLocale: string; locales: Record<string, RawLocaleConfig> };

const registry: Registry = JSON.parse(process.env.I18N_REGISTRY ?? '{"defaultLocale":"en","locales":{}}');

export const defaultLocale = registry.defaultLocale;
export const locales = Object.keys(registry.locales);
/** For language pickers: [{ code, name }] in folder order. */
export const localeOptions = locales.map((code) => ({ code, name: registry.locales[code].name }));

/** Cookie holding the chosen language. Read by the proxy. */
export const LOCALE_COOKIE = "locale";

export function isLocaleIn(reg: Registry, code: string | undefined): code is string {
  return code !== undefined && Object.hasOwn(reg.locales, code);
}

export function isLocale(code: string | undefined): code is string {
  return isLocaleIn(registry, code);
}

/** The locale itself, then its fallbacks, ending with the registry's default locale. */
export function fallbackChainIn(reg: Registry, code: string): string[] {
  const chain: string[] = [];
  for (let c: string | undefined = code; c && isLocaleIn(reg, c) && !chain.includes(c); ) {
    chain.push(c);
    c = reg.locales[c].fallback ?? (c === reg.defaultLocale ? undefined : reg.defaultLocale);
  }
  if (!chain.includes(reg.defaultLocale)) chain.push(reg.defaultLocale);
  return chain;
}

/** The locale itself, then its fallbacks, ending with the default locale. */
export function fallbackChain(code: string): string[] {
  return fallbackChainIn(registry, code);
}

const BASE: Omit<LocaleSettings, "code" | "name"> = {
  dir: "ltr",
  dateFormat: "YYYY-MM-DD",
  datePlaceholder: "",
  timeFormat: "HH:mm",
  timePlaceholder: "",
  weekStart: 1,
  workdays: [1, 2, 3, 4, 5],
};

export function localeSettingsIn(reg: Registry, code: string): LocaleSettings {
  const merged = Object.assign({}, BASE, ...fallbackChainIn(reg, code).reverse().map((c) => reg.locales[c]));
  delete merged.fallback;
  // Placeholders only inherit when the format they describe is inherited too.
  const own = reg.locales[code] ?? {};
  if (!merged.datePlaceholder || (own.dateFormat && !own.datePlaceholder)) merged.datePlaceholder = merged.dateFormat;
  if (!merged.timePlaceholder || (own.timeFormat && !own.timePlaceholder)) merged.timePlaceholder = merged.timeFormat;
  return { ...merged, code };
}

export function localeSettings(code: string): LocaleSettings {
  return localeSettingsIn(registry, code);
}

/**
 * Picks a supported locale from a cookie value and an Accept-Language header:
 * exact match first, then the same language with a different region ("de-CH" → "de").
 */
export function negotiateLocale(cookie: string | undefined, acceptLanguage: string | null): string {
  if (isLocale(cookie)) return cookie;
  const wanted = (acceptLanguage ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { tag: tag.toLowerCase(), q: q ? Number(q.slice(2)) : 1 };
    })
    .filter((w) => w.tag && w.tag !== "*" && w.q > 0)
    .sort((a, b) => b.q - a.q);

  const lower = new Map(locales.map((l) => [l.toLowerCase(), l]));
  const base = (tag: string) => tag.split("-")[0];
  for (const { tag } of wanted) {
    const exact = lower.get(tag) ?? lower.get(base(tag));
    if (exact) return exact;
    const sameLanguage = locales.find((l) => base(l.toLowerCase()) === base(tag));
    if (sameLanguage) return sameLanguage;
  }
  return defaultLocale;
}
