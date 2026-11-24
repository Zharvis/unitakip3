"use client";

import { ArrowRight } from "lucide-react";
import { Badge, Empty } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import type { PlanEntry } from "@/modules/schedules/plan-entry";
import type { UniPlanDiff } from "@/modules/schedules/uni-plan-diff";

type Entry = PlanEntry & { id: number };

/**
 * What confirming a Uni plan submission would change: added, changed and removed entries, then
 * how many stay the same. Shared by the student page's review panel and the full review page.
 */
export function SubmissionDiff({ diff }: { diff: UniPlanDiff<Entry> }) {
  const { t, f } = useI18n();
  const hasChanges = diff.added.length + diff.removed.length + diff.changed.length > 0;
  if (!hasChanges) return <Empty>{t("submissions.noChanges")}</Empty>;

  const describe = (e: PlanEntry) => (
    <>
      <span className="w-24 shrink-0 font-semibold">{f.weekday(e.weekday, "long")}</span>
      <span className="tabular-nums">
        {f.clock(e.start_time)}–{f.clock(e.end_time)}
      </span>
      {e.title ? <span>{e.title}</span> : <span className="text-mute">{t("submissions.untitled")}</span>}
    </>
  );

  return (
    <>
      <ul className="flex flex-col divide-y divide-line text-sm">
        {diff.added.map((e) => (
          <li key={`a${e.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="w-20 shrink-0">
              <Badge tone="blue">{t("submissions.added")}</Badge>
            </span>
            {describe(e)}
          </li>
        ))}
        {diff.changed.map(({ from, to }) => (
          <li key={`c${to.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="w-20 shrink-0">
              <Badge tone="amber">{t("submissions.changed")}</Badge>
            </span>
            <span className="flex flex-wrap items-center gap-x-3 text-mute line-through">{describe(from)}</span>
            <ArrowRight className="size-4 text-mute rtl:rotate-180" aria-label={t("submissions.becomes")} />
            <span className="flex flex-wrap items-center gap-x-3">{describe(to)}</span>
          </li>
        ))}
        {diff.removed.map((e) => (
          <li key={`r${e.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="w-20 shrink-0">
              <Badge>{t("submissions.removed")}</Badge>
            </span>
            <span className="flex flex-wrap items-center gap-x-3 text-mute line-through">{describe(e)}</span>
          </li>
        ))}
      </ul>
      {diff.unchanged.length > 0 && (
        <p className="border-t border-line py-2 text-sm text-mute">
          {t("submissions.unchangedCount", { count: diff.unchanged.length })}
        </p>
      )}
    </>
  );
}
