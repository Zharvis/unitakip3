"use client";

import { Search } from "lucide-react";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { PageFilters } from "@/components/page-actions";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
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
 * Duties toolbar for the editors (`/duties/draft`, the plan editor), with the filters in place:
 * - Optional leading slot (e.g. a view switch)
 * - Shared filters: Group/Club select, locale-aware Student name search, "Unassigned only",
 *   and optional "Show inactive" toggle
 * - Optional trailing actions slot (e.g. Coverage, Fairness, and Preview drawer triggers)
 * With `phoneMenu`, below `md` the actions hide (the page registers them as page actions) and the
 * filters move behind a "Filters" page action. `/duties` keeps the same filters behind a button
 * instead (`DutiesFilters`).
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
  phoneMenu = false,
}: DutiesFilterProps & {
  leadingSlot?: React.ReactNode;
  actions?: React.ReactNode;
  phoneMenu?: boolean;
}) {
  const { t } = useI18n();
  const fields = (
    <DutiesFilterFields
      groups={groups}
      groupId={groupId}
      onGroupChange={onGroupChange}
      search={search}
      onSearchChange={onSearchChange}
      unassignedOnly={unassignedOnly}
      onUnassignedOnlyChange={onUnassignedOnlyChange}
      showInactive={showInactive}
      onShowInactiveChange={onShowInactiveChange}
    />
  );
  return (
    <div className="flex flex-col gap-3 print:hidden">
      {(leadingSlot || actions) && (
        <div className={`flex flex-wrap items-center justify-between gap-2 ${phoneMenu && !leadingSlot ? "max-md:hidden" : ""}`}>
          <div className="flex flex-wrap items-center gap-2">{leadingSlot}</div>
          <div className={`flex flex-wrap items-center gap-2 ${phoneMenu ? "max-md:hidden" : ""}`}>{actions}</div>
        </div>
      )}

      {phoneMenu ? (
        <PageFilters label={t("duties.filters.open")} order={4}>
          {fields}
        </PageFilters>
      ) : (
        fields
      )}
    </div>
  );
}

export type DutiesFilterProps = {
  groups: readonly { id: number; publicId: string; name: string; kind: GroupKind }[];
  groupId: number | null;
  onGroupChange: (next: number | null) => void;
  search: string;
  onSearchChange: (next: string) => void;
  unassignedOnly: boolean;
  onUnassignedOnlyChange: (next: boolean) => void;
  showInactive?: boolean;
  onShowInactiveChange?: (next: boolean) => void;
};

/** The shared Duties filters: Group/Club, Student name search, "Unassigned only" and the optional "Show inactive". */
export function DutiesFilterFields({
  groups,
  groupId,
  onGroupChange,
  search,
  onSearchChange,
  unassignedOnly,
  onUnassignedOnlyChange,
  showInactive,
  onShowInactiveChange,
}: DutiesFilterProps) {
  const { t } = useI18n();
  return (
  <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
    <DutiesGroupFilter groups={groups} groupId={groupId} onGroupChange={onGroupChange} />

    <div className="relative min-w-[11rem] flex-1 sm:max-w-xs sm:flex-initial">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-faint"
      />
      <Input
        type="search"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder={t("duties.filters.searchPlaceholder")}
        aria-label={t("duties.filters.search")}
        className="w-full rounded-full ps-9"
      />
    </div>

    <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
      <Checkbox checked={unassignedOnly} onCheckedChange={(checked) => onUnassignedOnlyChange(checked === true)} />
      <span>{t("duties.filters.unassignedOnly")}</span>
    </label>

    {onShowInactiveChange && (
      <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
        <Checkbox
          checked={Boolean(showInactive)}
          onCheckedChange={(checked) => onShowInactiveChange(checked === true)}
        />
        <span>{t("duties.filters.showInactive")}</span>
      </label>
    )}
  </div>
  );
}
