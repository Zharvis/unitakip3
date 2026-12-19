// Translator + locale-aware formatters. Isomorphic: Server Components use it through
// getI18n() (lib/i18n/server.ts), Client Components through useI18n() (lib/i18n/client.tsx).

import { Fragment, createElement, type ReactNode } from "react";
import { IntlMessageFormat } from "intl-messageformat";
import type SourceMessages from "@/locales/en/messages.json";
import { APP_NAME } from "@/lib/app-name";
import type { LocaleSettings } from "./config";
import {
  WEEKDAY_NUMBERS,
  formatClock,
  formatDatePattern,
  is12h,
  zonedParts,
} from "@/lib/time";

export type Messages = { [key: string]: string | Messages };

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Every message id, e.g. "students.title". English (locales/en) is the source of truth. */
export type MessageKey = Leaves<typeof SourceMessages>;

export type MessageValues = Record<string, string | number | Date>;
type RichValues = Record<string, string | number | Date | ((chunks: ReactNode[]) => ReactNode)>;

/**
 * Something to show the user that the server can't translate itself (Server Actions don't
 * know the locale): a message id plus values. Never literal text: an error the server has no
 * message for reaches the user as errors.generic (see errorToMessage in lib/action.ts).
 */
export type Message = { key: MessageKey; values?: MessageValues };

export type I18n = ReturnType<typeof createI18n>;

export function createI18n(settings: LocaleSettings, messages: Messages) {
  const { code } = settings;
  const cache = new Map<string, IntlMessageFormat | null>();

  const lookup = (key: string) => {
    let node: string | Messages | undefined = messages;
    for (const part of key.split(".")) node = typeof node === "object" ? node[part] : undefined;
    return typeof node === "string" ? node : undefined;
  };

  const compile = (key: string) => {
    if (!cache.has(key)) {
      const source = lookup(key);
      if (source === undefined && process.env.NODE_ENV !== "production") {
        console.warn(`[i18n] Missing message "${key}" for ${code}.`);
      }
      cache.set(key, source === undefined ? null : new IntlMessageFormat(source, code));
    }
    return cache.get(key) ?? null;
  };

  /**
   * Translates a message id. Plurals, selects and numbers use ICU MessageFormat syntax. `{app}` is
   * the app's name in every message, so no message spells it out.
   */
  function t(key: MessageKey, values?: MessageValues): string {
    const fmt = compile(key);
    return fmt ? String(fmt.format({ app: APP_NAME, ...values })) : key;
  }

  /** Like t(), but tags in the message (`<link>…</link>`) are rendered by the given functions. */
  t.rich = (key: MessageKey, values: RichValues): ReactNode => {
    const fmt = compile(key);
    if (!fmt) return key;
    const out = fmt.format<ReactNode>({ app: APP_NAME, ...values } as Record<string, ReactNode>);
    return Array.isArray(out) ? createElement(Fragment, null, ...out.map((n, i) => createElement(Fragment, { key: i }, n))) : out;
  };

  /** Renders a Message returned by a Server Action. */
  t.message = (m: Message) => t(m.key, m.values);

  return { locale: code, settings, t, f: createFormatters(settings) };
}

function createFormatters(s: LocaleSettings) {
  const { code } = s;
  const collator = new Intl.Collator(code, { sensitivity: "base", numeric: true });
  const numbers = new Intl.NumberFormat(code);
  const lists = new Intl.ListFormat(code, { type: "conjunction", style: "long" });
  function list(items: readonly ReactNode[]): ReactNode {
    if (items.every((item) => typeof item === "string")) return lists.format(items);
    return createElement(
      Fragment,
      null,
      ...lists
        .formatToParts(items.map((_, i) => String(i)))
        .map((p, i) => createElement(Fragment, { key: i }, p.type === "element" ? items[Number(p.value)] : p.value)),
    );
  }

  const weekdayName = (n: number, width: "short" | "long") =>
    s.weekdayNames?.[width]?.[n - 1] ??
    // 2024-01-01 was a Monday, so day n of that week is weekday n.
    new Intl.DateTimeFormat(code, { weekday: width, timeZone: "UTC" }).format(Date.UTC(2024, 0, n));

  const monthYear = (year: number, month: number) => {
    const override = s.monthNames?.[month - 1];
    const fmt = new Intl.DateTimeFormat(code, { month: "long", year: "numeric", timeZone: "UTC" });
    const utc = Date.UTC(year, month - 1, 1);
    if (!override) return fmt.format(utc);
    return fmt
      .formatToParts(utc)
      .map((p) => (p.type === "month" ? override : p.value))
      .join("");
  };

  const dayPeriods: [string, string] =
    s.dayPeriods ??
    ([0, 13].map(
      (h) =>
        new Intl.DateTimeFormat(code, { hour: "numeric", hour12: true, timeZone: "UTC" })
          .formatToParts(Date.UTC(2024, 0, 1, h))
          .find((p) => p.type === "dayPeriod")?.value ?? (h ? "PM" : "AM"),
    ) as [string, string]);

  const clock = (hhmm: string) => formatClock(hhmm, s.timeFormat, dayPeriods);
  const isoDate = (iso: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return m ? formatDatePattern(+m[1], +m[2], +m[3], s.dateFormat) : "";
  };
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const date = (iso: string | Date) => {
    const p = zonedParts(iso);
    return formatDatePattern(p.year, p.month, p.day, s.dateFormat);
  };
  const time = (iso: string | Date) => {
    const p = zonedParts(iso);
    return clock(`${pad2(p.hour)}:${pad2(p.minute)}`);
  };

  return {
    /** Absolute instant -> facility-local date, e.g. "17.11.2026". */
    date,
    /** Absolute instant -> facility-local time, e.g. "14:05" or "2:05 PM". */
    time,
    dateTime: (iso: string | Date) => `${date(iso)} ${time(iso)}`,
    /** Wall-clock "HH:mm" (or "HH:mm:ss") -> display format ("" stays ""). */
    clock: (time: string) => (time ? clock(time.slice(0, 5)) : ""),
    /** "YYYY-MM-DD" -> display format ("" if malformed). */
    isoDate,
    is12h: is12h(s.timeFormat),
    weekday: weekdayName,
    /** Localized month and year heading for 1-based `month` (e.g. "December 2026"). */
    monthYear,
    /** Weekday numbers (1 = Mon … 7 = Sun) in display order, starting at the locale's first day. */
    week: [...WEEKDAY_NUMBERS.slice(s.weekStart - 1), ...WEEKDAY_NUMBERS.slice(0, s.weekStart - 1)] as number[],
    workdays: s.workdays,
    number: (n: number) => numbers.format(n),
    /**
     * Items joined as the locale lists them ("Ada, Ben and Cem", "Ada, Ben ve Cem"): text for text
     * (to pass into a message), else each item stays its own node, e.g. a link.
     */
    list: list as {
      (items: readonly string[]): string;
      (items: readonly ReactNode[]): ReactNode;
    },
    /** Locale-aware string comparison for sorting names (e.g. Turkish ç, ğ, ı, ö, ş, ü). */
    compare: collator.compare,
  };
}
