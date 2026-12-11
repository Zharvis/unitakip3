"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { GroupKind } from "@/lib/group-kind";
import { DEFAULT_DAYS } from "@/modules/schedules/exception-days";
import { useI18n } from "@/lib/i18n/client";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";

/** The periods to pick from, in days after today. */
const PERIODS = [DEFAULT_DAYS, 30, 60, 90] as const;

/** The overview's URL: the period (`days`, absent for the default) and the Group filter (`group`, as on the board). */
function overviewHref(days: number, group: string | null) {
  const p = new URLSearchParams();
  if (days !== DEFAULT_DAYS) p.set("days", String(days));
  if (group !== null) p.set("group", group);
  const qs = p.toString();
  return qs ? `/exceptions?${qs}` : "/exceptions";
}

/**
 * The period and the Group or Club filter (one at a time, like the board's). Each change goes to
 * the URL, which the page reads.
 */
export function OverviewFilters({
  days,
  groupPublicId,
  groups,
}: {
  days: number;
  groupPublicId: string | null;
  /** Every Group and Club. */
  groups: readonly { publicId: string; name: string; kind: GroupKind }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (d: number, g: string | null) => start(() => router.push(overviewHref(d, g)));
  // A period typed into the URL that isn't one of the options still shows as picked.
  const periods = PERIODS.includes(days as (typeof PERIODS)[number]) ? PERIODS : [...PERIODS, days].sort((a, b) => a - b);
  const periodItems = periods.map((d) => ({ value: String(d), label: t("exceptionsOverview.periodOption", { count: d }) }));

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <Field>
        <FieldLabel>{t("exceptionsOverview.period")}</FieldLabel>
        <Select
          items={periodItems}
          value={String(days)}
          onValueChange={(next) => {
            if (next) go(Number(next), groupPublicId);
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
      <GroupFilterSelect value={groupPublicId} groups={groups} onChange={(g) => go(days, g)} />
    </div>
  );
}
