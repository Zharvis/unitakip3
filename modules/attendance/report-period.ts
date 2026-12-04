// The attendance report, the pure part (client-safe): which mark columns it shows, and the period
// it covers, from the page's URL (`?from=YYYY-MM-DD&to=YYYY-MM-DD`, facility-local days).
import { parseId } from "@/lib/action";
import { dayParam, firstParam } from "@/lib/search-params";
import { localDayKey, localToDate, nextDayKey } from "@/lib/time";

type Mark = { id: number; retiredAt: string | null };

/**
 * The report's mark columns, in list order: every active mark, and a retired one only when some
 * row has a count for it.
 */
export function columns<M extends Mark>(marks: readonly M[], rows: readonly { counts: Record<number, number> }[]): M[] {
  const counted = new Set(rows.flatMap((r) => Object.entries(r.counts).filter(([, n]) => n > 0).map(([id]) => Number(id))));
  return marks.filter((m) => m.retiredAt === null || counted.has(m.id));
}

/** A period of whole facility-local days, both ends included, as "YYYY-MM-DD". */
export type Period = { from: string; to: string };

/** The facility-local month `now` falls in. */
function month(now: Date): Period {
  const [y, m] = localDayKey(now).split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/**
 * The period the URL asks for: its days, each defaulting to the current month's ends (one that
 * isn't a real day counts as missing); a reversed range is swapped.
 */
export function period(params: { from?: string | string[]; to?: string | string[] }, now = new Date()): Period {
  const fallback = month(now);
  const from = dayParam(params.from) ?? fallback.from;
  const to = dayParam(params.to) ?? fallback.to;
  return from <= to ? { from, to } : { from: to, to: from };
}

/**
 * A student's attendance page for a period (and Roll call title), so it shows the rate the
 * Report's row for that student shows. The period is always spelled out.
 */
export function studentHref(studentId: number, filters: PeriodFilters) {
  return `/attendance/students/${studentId}?${periodParams(filters)}`;
}

/** What the Report and a student's attendance page both filter by: a period and a Roll call title. */
export type PeriodFilters = { period: Period; titleId?: number | null };

/** Those filters as search params: the period always spelled out, the title only when there is one. */
export function periodParams({ period, titleId = null }: PeriodFilters): URLSearchParams {
  const p = new URLSearchParams({ from: period.from, to: period.to });
  if (titleId !== null) p.set("title", String(titleId));
  return p;
}

/** The Roll call title the URL asks for (`?title=`), when it is one of `titles`; else null (every title). */
export function titleParam(value: string | string[] | undefined, titles: readonly { id: number }[]): number | null {
  const wanted = parseId(firstParam(value));
  return titles.some((title) => title.id === wanted) ? wanted : null;
}

/** The instants a period covers: from its first day's local midnight up to (not including) the one after its last. */
export function periodBounds({ from, to }: Period): { from: Date; until: Date } {
  return { from: localToDate(`${from}T00:00`), until: localToDate(`${nextDayKey(to)}T00:00`) };
}
