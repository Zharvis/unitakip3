"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { Period } from "@/modules/attendance/report-period";
import { DateInput } from "@/components/date-time-inputs";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { input, label } from "@/components/ui";

type Filters = { period: Period; titleId: number | null; groupId: number | null };

/** The report's URL. The period is always spelled out, so a link keeps showing the same days. */
function reportHref({ period, titleId, groupId }: Filters) {
  const p = new URLSearchParams({ from: period.from, to: period.to });
  if (titleId !== null) p.set("title", String(titleId));
  if (groupId !== null) p.set("group", String(groupId));
  return `/attendance/report?${p}`;
}

/**
 * The report's filters: the period (start days, facility time), the Roll call title and the
 * Group or Club. Each change goes to the URL, which the page reads.
 */
export function ReportFilters({
  period,
  titleId,
  groupId,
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
  const current: Filters = { period, titleId, groupId };
  const go = (next: Partial<Filters>) => {
    const href = reportHref({ ...current, ...next });
    if (href !== reportHref(current)) start(() => router.push(href));
  };
  // A day field reports its value as it is typed: only a whole, real day moves the report.
  const day = (end: keyof Period) => (iso: string) => {
    if (iso) go({ period: { ...period, [end]: iso } });
  };

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <label className={label}>
        {t("common.from")}
        <DateInput value={period.from} onValue={day("from")} className={input} />
      </label>
      <label className={label}>
        {t("common.to")}
        <DateInput value={period.to} onValue={day("to")} className={input} />
      </label>
      <label className={label}>
        {t("attendance.report.titleFilter")}
        <select
          value={titleId ?? ""}
          onChange={(e) => go({ titleId: e.target.value ? Number(e.target.value) : null })}
          className={input}
        >
          <option value="">{t("attendance.report.allTitles")}</option>
          {titles.map((title) => (
            <option key={title.id} value={title.id}>
              {title.retiredAt ? t("attendance.report.retiredTitle", { name: title.name }) : title.name}
            </option>
          ))}
        </select>
      </label>
      <GroupFilterSelect value={groupId} groups={groups} onChange={(g) => go({ groupId: g })} />
    </div>
  );
}
