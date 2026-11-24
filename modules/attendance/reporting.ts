// The attendance report, the pure part (client-safe): which mark columns it shows, and the period
// it covers, from the page's URL (`?from=YYYY-MM-DD&to=YYYY-MM-DD`, facility-local days).
import { isDayKey, localDayKey, localToDate } from "@/lib/time";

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

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const day = (value: string | string[] | undefined) => {
  const v = first(value);
  return v !== undefined && isDayKey(v) ? v : null;
};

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
  const from = day(params.from) ?? fallback.from;
  const to = day(params.to) ?? fallback.to;
  return from <= to ? { from, to } : { from: to, to: from };
}

/** The instants a period covers: from its first day's local midnight up to (not including) the one after its last. */
export function periodBounds({ from, to }: Period): { from: Date; until: Date } {
  const [y, m, d] = to.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return { from: localToDate(`${from}T00:00`), until: localToDate(`${next}T00:00`) };
}
