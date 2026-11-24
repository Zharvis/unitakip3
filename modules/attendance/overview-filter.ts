// The Attendance overview's filter, as it lives in the URL (so a filtered view can be bookmarked
// or shared): a Roll call title (`title`), a date range on the start (`from`, `to`, facility-local
// days as "YYYY-MM-DD", either end open) and the page (`page`, absent for the first).
// Client-safe: the filter form builds its links with `overviewHref` too.
import { parseId } from "@/lib/action";
import { dayParam, firstParam, type SearchParams } from "@/lib/search-params";
import { localToDate, nextDayKey } from "@/lib/time";

/** How many Roll calls one page of the overview lists. */
export const OVERVIEW_PAGE_SIZE = 50;

export type OverviewFilter = {
  titleId: number | null;
  from: string | null;
  to: string | null;
  page: number;
};

/** The filter a URL's search params ask for; anything malformed is left out. */
export function overviewFilter(sp: SearchParams): OverviewFilter {
  const page = parseId(firstParam(sp.page));
  return { titleId: parseId(firstParam(sp.title)), from: dayParam(sp.from), to: dayParam(sp.to), page: page ?? 1 };
}

/** The overview's URL for a filter. */
export function overviewHref({ titleId, from, to, page }: OverviewFilter): string {
  const p = new URLSearchParams();
  if (titleId !== null) p.set("title", String(titleId));
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  if (page > 1) p.set("page", String(page));
  const qs = p.toString();
  return qs ? `/attendance?${qs}` : "/attendance";
}

/**
 * The instants a date range covers, on facility-time day boundaries: from Berlin midnight at the
 * start of `from` (inclusive) to Berlin midnight after `to` (exclusive). An open end is null.
 */
export function startedWithin(from: string | null, to: string | null): { from: string | null; before: string | null } {
  return {
    from: from ? localToDate(`${from}T00:00`).toISOString() : null,
    before: to ? localToDate(`${nextDayKey(to)}T00:00`).toISOString() : null,
  };
}
