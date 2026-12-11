"use client";

import { Search } from "lucide-react";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { input } from "@/components/ui";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";

/** Adapts client-state `groupId: number | null` filtering to `GroupFilterSelect`'s `publicId` value. */
export function DutiesGroupFilter({
  groups,
  groupId,
  onGroupChange,
}: {
  groups: readonly { id: number; publicId: string; name: string; kind: GroupKind }[];
  groupId: number | null;
  onGroupChange: (next: number | null) => void;
}) {
  return (
    <GroupFilterSelect
      value={groups.find((g) => g.id === groupId)?.publicId ?? null}
      groups={groups}
      onChange={(publicId) => onGroupChange(groups.find((g) => g.publicId === publicId)?.id ?? null)}
    />
  );
}

/**
 * Shared Duties toolbar for `/duties` (#149, #150, #151) and `/duties/draft` (#152):
 * - Optional leading slot (e.g. Round Matrix / Current Round view switch in #150)
 * - Shared filters: Group/Club select, locale-aware Student name search, "Unassigned only",
 *   and optional "Show inactive" toggle
 * - Optional trailing actions slot (e.g. Coverage, Fairness, and Preview drawer triggers)
 */
export function DutiesToolbar({
  groups,
  groupId,
  onGroupChange,
  search,
  onSearchChange,
  unassignedOnly,
  onUnassignedOnlyChange,
  showInactive,
  onShowInactiveChange,
  leadingSlot,
  actions,
}: {
  groups: readonly { id: number; publicId: string; name: string; kind: GroupKind }[];
  groupId: number | null;
  onGroupChange: (next: number | null) => void;
  search: string;
  onSearchChange: (next: string) => void;
  unassignedOnly: boolean;
  onUnassignedOnlyChange: (next: boolean) => void;
  showInactive?: boolean;
  onShowInactiveChange?: (next: boolean) => void;
  leadingSlot?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const { t } = useI18n();

  return (
    <div className="flex flex-col gap-3 print:hidden">
      {(leadingSlot || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">{leadingSlot}</div>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <DutiesGroupFilter groups={groups} groupId={groupId} onGroupChange={onGroupChange} />

        <div className="relative min-w-[11rem] flex-1 sm:max-w-xs sm:flex-initial">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-faint"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("duties.filters.searchPlaceholder")}
            aria-label={t("duties.filters.search")}
            className={`${input} w-full rounded-full ps-9`}
          />
        </div>

        <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            checked={unassignedOnly}
            onChange={(e) => onUnassignedOnlyChange(e.target.checked)}
            className="size-4 accent-pine"
          />
          <span>{t("duties.filters.unassignedOnly")}</span>
        </label>

        {onShowInactiveChange && (
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              checked={Boolean(showInactive)}
              onChange={(e) => onShowInactiveChange(e.target.checked)}
              className="size-4 accent-pine"
            />
            <span>{t("duties.filters.showInactive")}</span>
          </label>
        )}
      </div>
    </div>
  );
}
