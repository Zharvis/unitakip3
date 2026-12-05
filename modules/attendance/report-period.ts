// Client-safe filter types and URL builders shared by the Attendance Report and a student's
// attendance page (`?from=YYYY-MM-DD&to=YYYY-MM-DD`, facility-local days).

/** A period of whole facility-local days, both ends included, as "YYYY-MM-DD". */
export type Period = { from: string; to: string };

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
