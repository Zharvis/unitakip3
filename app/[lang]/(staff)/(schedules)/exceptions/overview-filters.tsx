"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { GroupKind } from "@/lib/group-kind";
import { DEFAULT_DAYS, PAST_RANGES, type OverviewPeriod } from "@/modules/schedules/exception-days";
import { useI18n } from "@/lib/i18n/client";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";

/** The periods to pick from, in days after today. */
const PERIODS = [DEFAULT_DAYS, 30, 60, 90] as const;

/** The select's value for a period: the upcoming days, or `past-` and the range. */
const periodValue = (p: OverviewPeriod) => (p.kind === "past" ? `past-${p.range}` : String(p.days));

function periodFromValue(value: string): OverviewPeriod {
  const range = PAST_RANGES.find((r) => value === `past-${r}`);
  return range ? { kind: "past", range } : { kind: "upcoming", days: Number(value) };
}

/**
 * The overview's URL: the period (`past` for a past range, else `days`, absent for the default)
 * and the Group filter (`group`, as on the board).
 */
function overviewHref(period: OverviewPeriod, group: string | null) {
  const p = new URLSearchParams();
  if (period.kind === "past") p.set("past", period.range);
  else if (period.days !== DEFAULT_DAYS) p.set("days", String(period.days));
  if (group !== null) p.set("group", group);
  const qs = p.toString();
  return qs ? `/exceptions?${qs}` : "/exceptions";
}

/**
 * The period (upcoming, or a past range to look back on) and the Group or Club filter (one at a
 * time, like the board's). Each change goes to the URL, which the page reads.
 */
export function OverviewFilters({
  period,
  groupPublicId,
  groups,
}: {
  period: OverviewPeriod;
  groupPublicId: string | null;
  /** Every Group and Club. */
  groups: readonly { publicId: string; name: string; kind: GroupKind }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (p: OverviewPeriod, g: string | null) => start(() => router.push(overviewHref(p, g)));
  // A period typed into the URL that isn't one of the options still shows as picked.
  const days: readonly number[] =
    period.kind === "past" || PERIODS.includes(period.days as (typeof PERIODS)[number])
      ? PERIODS
      : [...PERIODS, period.days].sort((a, b) => a - b);
  const pastLabels = { week: t("exceptionsOverview.pastWeek"), "30": t("exceptionsOverview.past30") };
  const periodItems = [
    ...days.map((d) => ({ value: String(d), label: t("exceptionsOverview.periodOption", { count: d }) })),
    ...PAST_RANGES.map((r) => ({ value: `past-${r}`, label: pastLabels[r] })),
  ];

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <Field>
        <FieldLabel>{t("exceptionsOverview.period")}</FieldLabel>
        <Select
          items={periodItems}
          value={periodValue(period)}
          onValueChange={(next) => {
            if (next) go(periodFromValue(next), groupPublicId);
          }}
        >
          <SelectTrigger />
          <SelectContent>
            {periodItems.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <GroupFilterSelect value={groupPublicId} groups={groups} onChange={(g) => go(period, g)} />
    </div>
  );
}
