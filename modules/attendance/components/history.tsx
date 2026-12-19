// The pieces staff's per-student attendance page and a Student account's My attendance share
// (shaped by `../history.ts`): the All / Not present switch, totals per mark, and Roll calls
// grouped by week and day.
import Link from "next/link";
import type { ReactNode } from "react";
import type { I18n } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import { dayHeading, weekHeading, weeksOf, type markTotals } from "../history";
import { MarkBadge } from "./mark-icon";

/** All / Not present, as two links (the page reads the choice from its URL). */
export function ShowFilter({ t, notPresent, hrefs }: { t: I18n["t"]; notPresent: boolean; hrefs: { all: string; notPresent: string } }) {
  return (
    <nav className="inline-flex gap-1 rounded-full bg-sunken p-1 text-sm" aria-label={t("attendance.history.filter")}>
      {[false, true].map((only) => (
        <Link
          key={String(only)}
          href={only ? hrefs.notPresent : hrefs.all}
          aria-current={only === notPresent ? "page" : undefined}
          className={`rounded-full px-3.5 py-1 transition-all ${
            only === notPresent ? "bg-surface font-bold text-ink-strong shadow-[var(--shadow-card)]" : "font-semibold text-mute hover:text-ink"
          }`}
        >
          {t(only ? "attendance.history.notPresent" : "attendance.history.all")}
        </Link>
      ))}
    </nav>
  );
}

/** One line of totals per mark, e.g. "✓ Var 40 · ✗ Yok 3 · G Geç 5", and the unmarked apart. */
export function MarkTotals({ t, f, totals }: { t: I18n["t"]; f: I18n["f"]; totals: ReturnType<typeof markTotals> }) {
  if (totals.marks.length === 0 && totals.unmarked === 0) return null;
  return (
    <ul aria-label={t("attendance.history.totals")} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      {totals.marks.map(({ mark, count }) => (
        <li key={mark.id} className="inline-flex items-center gap-1.5">
          <MarkBadge mark={mark} />
          <span>
            {mark.name} <span className="font-bold text-ink-strong tabular-nums">{f.number(count)}</span>
          </span>
        </li>
      ))}
      {totals.unmarked > 0 && <li className="text-mute">{t("attendance.history.unmarked", { count: totals.unmarked })}</li>}
    </ul>
  );
}

/**
 * Newest-first Roll calls as weeks ("This week", "Last week", else its days), each with its days
 * ("Today", "Yesterday", else the weekday), each day's Roll calls drawn by `item`.
 */
export function HistoryWeeks<T extends { startedAt: string }>({
  i18n,
  items,
  itemKey,
  item,
}: {
  i18n: I18n;
  items: readonly T[];
  itemKey: (it: T) => string | number;
  item: (it: T) => ReactNode;
}) {
  const today = localDayKey(new Date());
  return (
    <ol className="flex flex-col gap-6">
      {weeksOf(items).map((week) => {
        const heading = weekHeading(i18n, week, today);
        return (
          <li key={week.from} className="flex flex-col gap-3">
            <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold text-ink-strong">
              {heading.label}
              {heading.range && <span className="text-xs font-semibold text-mute tabular-nums">{heading.range}</span>}
            </h3>
            <ol className="flex flex-col gap-4">
              {week.days.map((day) => (
                <li key={day.day}>
                  <h4 className="mb-2 text-xs font-bold text-mute">
                    <time dateTime={day.day}>{dayHeading(i18n, day.day, today)}</time>
                  </h4>
                  <ul className="flex flex-col gap-2 border-s-2 border-line ps-4">
                    {day.items.map((it) => (
                      <li key={itemKey(it)}>{item(it)}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}
