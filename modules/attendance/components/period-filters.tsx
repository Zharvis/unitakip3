"use client";

import { useMemo } from "react";
import { cycleLabel, cyclesNewestFirst, matchingCycle, type Cycle } from "@/lib/cycles";
import { useI18n } from "@/lib/i18n/client";
import { cyclePeriod, type Period } from "@/modules/attendance/report-period";
import { DateInput } from "@/components/date-time-inputs";
import { input } from "@/components/ui";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";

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
  const orderedCycles = useMemo(() => cyclesNewestFirst(cycles), [cycles]);
  const matched = orderedCycles.length > 0 ? matchingCycle(orderedCycles, period) : null;
  const cycleItems = useMemo(
    () => orderedCycles.map((cycle) => ({ value: String(cycle.id), label: cycleLabel(i18n, cycle) })),
    [orderedCycles, i18n],
  );
  const titleItems = useMemo(
    () => [
      { value: "", label: t("attendance.report.allTitles") },
      ...titles.map((title) => ({
        value: String(title.id),
        label: title.retiredAt ? t("attendance.report.retiredTitle", { name: title.name }) : title.name,
      })),
    ],
    [titles, t],
  );

  // A day field reports its value as it is typed: only a whole, real day moves the page.
  const day = (end: keyof Period) => (iso: string) => {
    if (iso) onChange({ period: { ...period, [end]: iso } });
  };

  return (
    <>
      <Field>
        <FieldLabel>{t("common.from")}</FieldLabel>
        <DateInput key={`from-${period.from}-${resetKey}`} value={period.from} onValue={day("from")} className={input} />
      </Field>
      <Field>
        <FieldLabel>{t("common.to")}</FieldLabel>
        <DateInput key={`to-${period.to}-${resetKey}`} value={period.to} onValue={day("to")} className={input} />
      </Field>
      {orderedCycles.length > 0 && (
        <Field>
          <FieldLabel>{t("attendance.report.cycleFilter")}</FieldLabel>
          <Select
            items={cycleItems}
            value={matched ? String(matched.id) : null}
            placeholder={t("attendance.report.customCycle")}
            onValueChange={(next) => {
              const picked = orderedCycles.find((c) => String(c.id) === next);
              if (picked) onChange({ period: cyclePeriod(picked) });
            }}
          >
            <SelectTrigger className="max-w-full tabular-nums" />
            <SelectContent className="tabular-nums">
              {cycleItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      <Field>
        <FieldLabel>{t("attendance.report.titleFilter")}</FieldLabel>
        <Select
          items={titleItems}
          value={titleId === null ? "" : String(titleId)}
          onValueChange={(next) => onChange({ titleId: next ? Number(next) : null })}
        >
          <SelectTrigger />
          <SelectContent>
            {titleItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </>
  );
}
