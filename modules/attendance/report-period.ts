// Client-safe filter types, period resolution, and URL builders shared by the Attendance Report
// and a student's attendance page (`?from=YYYY-MM-DD&to=YYYY-MM-DD`, facility-local days).
import { cycleCoveringDay, type CycleRange } from "@/lib/cycles";
import { dayParam } from "@/lib/search-params";
import { localDayKey, localToDate, localWeekday, nextDayKey, shiftDayKey } from "@/lib/time";

/** A period of whole facility-local days, both ends included, as "YYYY-MM-DD". */
export type Period = { from: string; to: string };

/** Half-open `[from, until)` UTC instants for an inclusive facility-local `Period`. */
export function periodBounds({ from, to }: Period): { from: Date; until: Date } {
  return { from: localToDate(`${from}T00:00`), until: localToDate(`${nextDayKey(to)}T00:00`) };
}

/** Converts a Core Cycle's inclusive bounds to an Attendance `Period`. */
export function cyclePeriod(cycle: CycleRange): Period {
  return { from: cycle.firstDay, to: cycle.lastDay };
}

/** The calendar month containing `now` in facility time (`Europe/Berlin`). */
export function monthOf(now: Date): Period {
  const [y, m] = localDayKey(now).split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

export const QUICK_PERIODS = ["today", "yesterday", "thisWeek", "lastWeek"] as const;
export type QuickPeriod = (typeof QUICK_PERIODS)[number];

/**
 * Resolves a quick-filter preset to an inclusive facility-local `Period` ("YYYY-MM-DD") for `now`.
 */
export function quickPeriod(preset: QuickPeriod, now: Date): Period {
  const today = localDayKey(now);
  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const day = shiftDayKey(today, -1);
    return { from: day, to: day };
  }
  const monday = shiftDayKey(today, -(localWeekday(now) - 1));
  if (preset === "thisWeek") return { from: monday, to: shiftDayKey(monday, 6) };
  return { from: shiftDayKey(monday, -7), to: shiftDayKey(monday, -1) };
}

/** Returns the quick-filter preset matching `period` exactly for `now`, or `null`. */
export function matchingQuickPeriod(period: Period, now: Date): QuickPeriod | null {
  for (const preset of QUICK_PERIODS) {
    const candidate = quickPeriod(preset, now);
    if (candidate.from === period.from && candidate.to === period.to) return preset;
  }
  return null;
}

/**
 * Default Attendance period for `now` in facility time (`Europe/Berlin`): the Cycle covering `now`
 * when one exists, or the current calendar month otherwise.
 */
export function defaultPeriod(now: Date, cycles: readonly CycleRange[]): Period {
  const active = cycleCoveringDay(cycles, localDayKey(now));
  return active ? cyclePeriod(active) : monthOf(now);
}

/**
 * Resolves `from`/`to` URL params against the default period (`defaultPeriod(now, cycles)`),
 * swapping reversed bounds. Explicit valid dates always override the active Cycle.
 */
export function resolvePeriod(
  params: { from?: string | string[]; to?: string | string[] },
  now: Date,
  cycles: readonly CycleRange[],
): Period {
  const fallback = defaultPeriod(now, cycles);
  const from = dayParam(params.from) ?? fallback.from;
  const to = dayParam(params.to) ?? fallback.to;
  return from <= to ? { from, to } : { from: to, to: from };
}

/** What the Report and a student's attendance page both filter by: a period and a Roll call title. */
export type PeriodFilters = { period: Period; titleId?: number | null };

/** How the Report orders the students in each Group section: by name (the default) or by rate. */
export type ReportSort = "name" | "rate";

/** How the Report displays data: the per-Roll-call spreadsheet matrix (default) or the mark-counts summary. */
export type ReportView = "matrix" | "summary";

/** Resolves the `?view=` search param: `"summary"` or the default `"matrix"`. */
export function resolveReportView(value: string | string[] | undefined): ReportView {
  const first = Array.isArray(value) ? value[0] : value;
  return first === "summary" ? "summary" : "matrix";
}

/** The Report's filters, as serialized in its URL. */
export type ReportUrlFilters = {
  period: Period;
  titleId?: number | null;
  groupId?: number | null;
  sort?: ReportSort;
  view?: ReportView;
};

/** Period + optional Roll call title as search params: the period is always spelled out. */
export function periodParams({ period, titleId = null }: PeriodFilters): URLSearchParams {
  const p = new URLSearchParams({ from: period.from, to: period.to });
  if (titleId !== null) p.set("title", String(titleId));
  return p;
}

/**
 * The Report's URL. The period is always spelled out, so a link keeps showing the same days; the
 * sort and view only when they aren't their defaults (name, matrix).
 */
export function reportHref({ period, titleId = null, groupId = null, sort = "name", view = "matrix" }: ReportUrlFilters): string {
  const p = periodParams({ period, titleId });
  if (groupId !== null) p.set("group", String(groupId));
  if (sort !== "name") p.set("sort", sort);
  if (view !== "matrix") p.set("view", view);
  return `/attendance/report?${p}`;
}

/**
 * A student's attendance page for a period (and Roll call title), so it shows the rate the
 * Report's row for that student shows. The period is always spelled out.
 */
export function studentHref(studentId: number, filters: PeriodFilters): string {
  return `/attendance/students/${studentId}?${periodParams(filters)}`;
}
