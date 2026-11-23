"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { kindSections, type GroupKind } from "@/lib/group-kind";
import { DEFAULT_DAYS } from "@/lib/exception-days";
import { useI18n } from "@/lib/i18n/client";
import { input, label } from "@/components/ui";

/** The periods to pick from, in days after today. */
const PERIODS = [DEFAULT_DAYS, 30, 60, 90] as const;

/** The overview's URL: the period (`days`, absent for the default) and the Group filter (`group`, as on the board). */
function overviewHref(days: number, group: number | null) {
  const p = new URLSearchParams();
  if (days !== DEFAULT_DAYS) p.set("days", String(days));
  if (group !== null) p.set("group", String(group));
  const qs = p.toString();
  return qs ? `/exceptions?${qs}` : "/exceptions";
}

/**
 * The period and the Group or Club filter (one at a time, like the board's). Each change goes to
 * the URL, which the page reads.
 */
export function OverviewFilters({
  days,
  groupId,
  groups,
}: {
  days: number;
  groupId: number | null;
  /** Every Group and Club, by name. */
  groups: readonly { id: number; name: string; kind: GroupKind }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (d: number, g: number | null) => start(() => router.push(overviewHref(d, g)));
  // A period typed into the URL that isn't one of the options still shows as picked.
  const periods = PERIODS.includes(days as (typeof PERIODS)[number]) ? PERIODS : [...PERIODS, days].sort((a, b) => a - b);

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <label className={label}>
        {t("exceptionsOverview.period")}
        <select value={days} onChange={(e) => go(Number(e.target.value), groupId)} className={input}>
          {periods.map((d) => (
            <option key={d} value={d}>
              {t("exceptionsOverview.periodOption", { count: d })}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        {t("board.groupFilter")}
        <select
          value={groupId ?? ""}
          onChange={(e) => go(days, e.target.value ? Number(e.target.value) : null)}
          className={input}
        >
          <option value="">{t("board.allStudents")}</option>
          {kindSections(groups)
            .filter((s) => s.items.length > 0)
            .map((s) => (
              <optgroup key={s.kind} label={t(s.label)}>
                {s.items.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </optgroup>
            ))}
        </select>
      </label>
    </div>
  );
}
