"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useI18n } from "@/lib/i18n/client";
import { studentHref, type Period } from "@/modules/attendance/report-period";
import { DateInput } from "@/components/date-time-inputs";
import { input, label } from "@/components/ui";

type Filters = { period: Period; titleId: number | null };

/**
 * A student's attendance page's filters, as the Report's: the period (start days, facility time)
 * and the Roll call title. Each change goes to the URL, which the page reads.
 */
export function StudentFilters({
  studentId,
  period,
  titleId,
  titles,
}: Filters & {
  studentId: number;
  /** Every Roll call title, retired ones included (old Roll calls keep them). */
  titles: readonly { id: number; name: string; retiredAt: string | null }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const current: Filters = { period, titleId };
  const go = (next: Partial<Filters>) => {
    const href = studentHref(studentId, { ...current, ...next });
    if (href !== studentHref(studentId, current)) start(() => router.push(href));
  };
  // A day field reports its value as it is typed: only a whole, real day moves the page.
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
    </div>
  );
}
