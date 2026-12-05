"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { GroupFilterSelect } from "@/components/group-filter-select";
import type { GroupKind } from "@/lib/group-kind";
import type { ScheduleFlag } from "@/modules/schedules/schedule-flags";
import { uniPlansHref, type UniPlanSort } from "@/modules/schedules/uni-plan-rows";

/** The status table's Group filter: picking a Group or Club puts it in the URL's `group`. */
export function UniPlansGroupFilter({
  value,
  groups,
  attention,
  sort,
}: {
  value: number | null;
  groups: readonly { id: number; name: string; kind: GroupKind }[];
  /** The flag filter and sort to keep in the URL. */
  attention: ScheduleFlag | null;
  sort: UniPlanSort;
}) {
  const router = useRouter();
  const [filtering, startFilter] = useTransition();
  return (
    <div className="max-w-full" aria-busy={filtering}>
      <GroupFilterSelect
        value={value}
        groups={groups}
        onChange={(group) => startFilter(() => router.push(uniPlansHref({ group, attention, sort })))}
      />
    </div>
  );
}
