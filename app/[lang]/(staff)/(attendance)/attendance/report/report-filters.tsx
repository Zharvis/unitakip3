"use client";

import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { ReportSort } from "@/modules/attendance/rate";
import { PeriodFilters } from "@/modules/attendance/components/period-filters";
import { periodParams, type Period } from "@/modules/attendance/report-period";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { label } from "@/components/ui";

type Filters = { period: Period; titleId: number | null; groupId: number | null; sort: ReportSort };

/**
 * The report's URL. The period is always spelled out, so a link keeps showing the same days; the
 * sort only when it isn't the default (name).
 */
function reportHref({ period, titleId, groupId, sort }: Filters) {
  const p = periodParams({ period, titleId });
  if (groupId !== null) p.set("group", String(groupId));
  if (sort !== "name") p.set("sort", sort);
  return `/attendance/report?${p}`;
}

/**
 * The report's filters: the period (start days, facility time), the Roll call title, the Group or
 * Club, and the sort (name or Attendance rate). Each change goes to the URL, which the page reads.
 */
export function ReportFilters({
  period,
  titleId,
  groupId,
  sort,
  titles,
  groups,
}: Filters & {
  /** Every Roll call title, retired ones included (old Roll calls keep them). */
  titles: readonly { id: number; name: string; retiredAt: string | null }[];
  groups: readonly { id: number; name: string; kind: GroupKind }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const sortLabel = useId();
  const current: Filters = { period, titleId, groupId, sort };
  const go = (next: Partial<Filters>) => {
    const href = reportHref({ ...current, ...next });
    if (href !== reportHref(current)) start(() => router.push(href));
  };

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <PeriodFilters period={period} titleId={titleId} titles={titles} onChange={go} />
      <GroupFilterSelect value={groupId} groups={groups} onChange={(g) => go({ groupId: g })} />
      <div className={label}>
        <span id={sortLabel}>{t("attendance.report.sort")}</span>
        <div role="group" aria-labelledby={sortLabel} className="inline-flex items-center rounded-full bg-sunken p-0.5">
          {(["name", "rate"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={sort === value}
              onClick={() => go({ sort: value })}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                sort === value ? "bg-surface text-ink-strong shadow-[var(--shadow-card)]" : "text-mute hover:text-ink"
              }`}
            >
              {t(value === "name" ? "attendance.report.sortName" : "attendance.report.sortRate")}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
