"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { Cycle } from "@/lib/cycles";
import { PeriodFilters } from "@/modules/attendance/components/period-filters";
import { studentHref, type Period } from "@/modules/attendance/report-period";

type Filters = { period: Period; titleId: number | null };

/**
 * A student's attendance page's filters, as the Report's: the period (start days, facility time,
 * plus the quick Cycle selector when Cycles exist) and the Roll call title. Each change goes to
 * the URL, which the page reads.
 */
export function StudentFilters({
  studentPublicId,
  period,
  titleId,
  notPresent,
  cycles,
  titles,
}: Filters & {
  studentPublicId: string;
  /** Whether the not-present filter is on: a new period or title keeps it. */
  notPresent: boolean;
  /** Facility Cycles, newest first. */
  cycles: readonly Cycle[];
  /** Every Roll call title, retired ones included (old Roll calls keep them). */
  titles: readonly { id: number; name: string; retiredAt: string | null }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const current: Filters = { period, titleId };
  const go = (next: Partial<Filters>) => {
    const href = studentHref(studentPublicId, { ...current, ...next, notPresent });
    if (href !== studentHref(studentPublicId, { ...current, notPresent })) start(() => router.push(href));
  };

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <PeriodFilters period={period} titleId={titleId} titles={titles} cycles={cycles} onChange={go} />
    </div>
  );
}
