"use client";

import { useI18n } from "@/lib/i18n/client";
import type { Period } from "@/modules/attendance/report-period";
import { DateInput } from "@/components/date-time-inputs";
import { input, label } from "@/components/ui";

/**
 * The filters the Report and a student's attendance page share: the period (start days, facility
 * time) and the Roll call title. `onChange` gets what changed; a day field only reports a whole,
 * real day. Renders the fields alone, for the caller's filter row.
 */
export function PeriodFilters({
  period,
  titleId,
  titles,
  onChange,
}: {
  period: Period;
  titleId: number | null;
  /** Every Roll call title, retired ones included (old Roll calls keep them). */
  titles: readonly { id: number; name: string; retiredAt: string | null }[];
  onChange: (next: { period?: Period; titleId?: number | null }) => void;
}) {
  const { t } = useI18n();
  // A day field reports its value as it is typed: only a whole, real day moves the page.
  const day = (end: keyof Period) => (iso: string) => {
    if (iso) onChange({ period: { ...period, [end]: iso } });
  };

  return (
    <>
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
          onChange={(e) => onChange({ titleId: e.target.value ? Number(e.target.value) : null })}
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
    </>
  );
}
