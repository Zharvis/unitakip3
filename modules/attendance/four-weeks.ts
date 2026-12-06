// The 4 weeks My attendance covers (docs/CONTEXT.md, "My attendance"): a Monday-aligned grid of
// four calendar weeks ending today in facility time. The Attendance rate on the My attendance
// page and the calendar on student Home use the same window. Pure and client-safe.
import { localDayKey, localWeekday } from "@/lib/time";
import type { Period } from "./report-period";

/**
 * First and last day ("YYYY-MM-DD", inclusive) of the Monday-aligned 4-week grid ending on `now`'s
 * facility day: from the Monday three weeks before this week's, so 22 to 28 days.
 */
export function mondayAlignedFourWeeks(now: Date): Period {
  const to = localDayKey(now);
  const [y, m, d] = to.split("-").map(Number);
  const back = localWeekday(now) - 1 + 21;
  const from = new Date(Date.UTC(y, m - 1, d - back)).toISOString().slice(0, 10);
  return { from, to };
}
