"use client";

import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";
import { List, Table2 } from "lucide-react";
import type { Cycle } from "@/lib/cycles";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { PeriodFilters } from "@/modules/attendance/components/period-filters";
import { reportHref, type Period, type ReportSort, type ReportView } from "@/modules/attendance/report-period";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { label } from "@/components/ui";

type Filters = { period: Period; titleId: number | null; groupId: number | null; sort: ReportSort; view: ReportView };

/**
 * The report's filters: the period (start days, facility time), the Roll call title, the Group or
 * Club, the sort (name or Attendance rate) and the layout view (spreadsheet matrix or summary).
 * Each change goes to the URL, which the page reads.
 */
export function ReportFilters({
  period,
  titleId,
  groupId,
  sort,
  view,
  cycles,
  titles,
  groups,
}: Filters & {
  /** Facility Cycles, newest first. */
  cycles: readonly Cycle[];
  /** Every Roll call title, retired ones included (old Roll calls keep them). */
  titles: readonly { id: number; name: string; retiredAt: string | null }[];
  groups: readonly { id: number; name: string; kind: GroupKind }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const sortLabel = useId();
  const viewLabel = useId();
  const current: Filters = { period, titleId, groupId, sort, view };
  const go = (next: Partial<Filters>) => {
    const href = reportHref({ ...current, ...next });
    if (href !== reportHref(current)) start(() => router.push(href));
  };

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <PeriodFilters period={period} titleId={titleId} titles={titles} cycles={cycles} onChange={go} />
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
      <div className={label}>
        <span id={viewLabel}>{t("attendance.report.view")}</span>
        <div role="group" aria-labelledby={viewLabel} className="inline-flex items-center rounded-full bg-sunken p-0.5">
          {(["matrix", "summary"] as const).map((value) => {
            const Icon = value === "matrix" ? Table2 : List;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => go({ view: value })}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  view === value ? "bg-surface text-ink-strong shadow-[var(--shadow-card)]" : "text-mute hover:text-ink"
                }`}
              >
                <Icon aria-hidden className="size-3.5 shrink-0" />
                {t(value === "matrix" ? "attendance.report.viewMatrix" : "attendance.report.viewSummary")}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
