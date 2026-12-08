"use client";

import { useId, useMemo } from "react";
import { cycleLabel, cyclesNewestFirst, matchingCycle, type Cycle } from "@/lib/cycles";
import { useI18n } from "@/lib/i18n/client";
import { cyclePeriod, type Period } from "@/modules/attendance/report-period";
import { DateInput } from "@/components/date-time-inputs";
import { input, label } from "@/components/ui";

/**
 * The filters the Report and a student's attendance page share: the period (start days, facility
 * time), a quick Cycle selector when at least one Cycle exists, and the Roll call title.
 * `onChange` gets what changed; a day field only reports a whole, real day. Renders the fields
 * alone, for the caller's filter row.
 */
export function PeriodFilters({
  period,
  titleId,
  titles,
  cycles = [],
  resetKey = 0,
  onChange,
}: {
  period: Period;
  titleId: number | null;
  /** Every Roll call title, retired ones included (old Roll calls keep them). */
  titles: readonly { id: number; name: string; retiredAt: string | null }[];
  /** Facility Cycles, newest first. When empty, the quick Cycle selector is not rendered. */
  cycles?: readonly Cycle[];
  /** Incremented by callers when a date change is rejected so masked inputs snap back. */
  resetKey?: number;
  onChange: (next: { period?: Period; titleId?: number | null }) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const cycleSelectId = useId();
  const orderedCycles = useMemo(() => cyclesNewestFirst(cycles), [cycles]);
  const matched = orderedCycles.length > 0 ? matchingCycle(orderedCycles, period) : null;

  // A day field reports its value as it is typed: only a whole, real day moves the page.
  const day = (end: keyof Period) => (iso: string) => {
    if (iso) onChange({ period: { ...period, [end]: iso } });
  };

  return (
    <>
      <label className={label}>
        {t("common.from")}
        <DateInput key={`from-${period.from}-${resetKey}`} value={period.from} onValue={day("from")} className={input} />
      </label>
      <label className={label}>
        {t("common.to")}
        <DateInput key={`to-${period.to}-${resetKey}`} value={period.to} onValue={day("to")} className={input} />
      </label>
      {orderedCycles.length > 0 && (
        <label htmlFor={cycleSelectId} className={label}>
          {t("attendance.report.cycleFilter")}
          <select
            id={cycleSelectId}
            value={matched ? String(matched.id) : ""}
            onChange={(e) => {
              const picked = orderedCycles.find((c) => String(c.id) === e.target.value);
              if (picked) onChange({ period: cyclePeriod(picked) });
            }}
            className={`${input} max-w-full tabular-nums`}
          >
            {!matched && (
              <option value="" disabled>
                {t("attendance.report.customCycle")}
              </option>
            )}
            {orderedCycles.map((cycle) => (
              <option key={cycle.id} value={String(cycle.id)}>
                {cycleLabel(i18n, cycle)}
              </option>
            ))}
          </select>
        </label>
      )}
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
