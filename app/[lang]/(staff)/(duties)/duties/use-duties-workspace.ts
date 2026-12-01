"use client";

import { useCallback, useMemo, useState } from "react";
import { BREAKPOINT, useMediaQuery } from "@/lib/device";
import { useI18n } from "@/lib/i18n/client";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import {
  DEFAULT_FAIRNESS_WINDOW,
  type DraftRoundColumn,
  type DutyPlanStudent,
  type FairnessWindow,
  type PublishedRound,
} from "@/modules/duties/plans-model";
import {
  projectDutiesWorkspace,
  type DutiesFilter,
  type DutiesLocale,
  type FairnessSort,
  type RoundMatrixGroup,
  type RoundWindow,
} from "@/modules/duties/workspace-model";

/**
 * Memoised locale/formatter bundle shared by every Staff Duties client screen so Student name
 * sorting, full-name formatting, and date/number formatting stay consistent across views.
 */
export function useDutiesLocale(): DutiesLocale {
  const { locale, settings, t, f } = useI18n();

  const formatSortName = useCallback(
    (s: DutyPlanStudent) => t("common.sortName", { first: s.firstName, last: s.lastName }),
    [t],
  );

  const formatFullName = useCallback(
    (s: DutyPlanStudent) => t("common.fullName", { first: s.firstName, last: s.lastName }),
    [t],
  );

  return useMemo<DutiesLocale>(
    () => ({
      locale,
      dateFormat: settings.dateFormat,
      compare: f.compare,
      formatSortName,
      formatFullName,
      formatDate: f.date,
      formatNumber: f.number,
    }),
    [locale, settings.dateFormat, f.compare, formatSortName, formatFullName, f.date, f.number],
  );
}

/**
 * Shared state and projection wiring for `/duties` (`DutiesWorkspace`) and `/duties/draft`
 * (`DraftEditor`): owns toolbar filters, Round/Fairness window & sort state, pinned Fairness
 * layout state, Duty cross-highlighting, and the single `projectDutiesWorkspace` projection pass.
 */
export function useDutiesWorkspace({
  rounds,
  draft = null,
  dutyTypes,
  students,
  groupBy,
}: {
  rounds: readonly PublishedRound[];
  draft?: DraftRoundColumn | null;
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  groupBy?: readonly RoundMatrixGroup[];
}) {
  const localeBundle = useDutiesLocale();
  const isWideDesktop = useMediaQuery(BREAKPOINT.xl);

  const [groupId, setGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [roundWindow, setRoundWindow] = useState<RoundWindow>("recent");
  const [highlightedDutyTypeId, setHighlightedDutyTypeId] = useState<number | null>(null);
  const [fairnessOpen, setFairnessOpen] = useState(false);
  const [fairnessPinned, setFairnessPinned] = useState(false);
  const [fairnessWindow, setFairnessWindow] = useState<FairnessWindow>(DEFAULT_FAIRNESS_WINDOW);
  const [fairnessSort, setFairnessSort] = useState<FairnessSort>(null);

  const isFairnessPinned = fairnessOpen && fairnessPinned && isWideDesktop;

  const filter = useMemo<DutiesFilter>(
    () => ({ groupId, search, unassignedOnly, showInactive }),
    [groupId, search, unassignedOnly, showInactive],
  );

  const workspace = useMemo(
    () =>
      projectDutiesWorkspace({
        rounds,
        draft,
        dutyTypes,
        students,
        filter,
        roundWindow,
        fairnessWindow,
        fairnessSort,
        groupBy,
        locale: localeBundle,
      }),
    [
      rounds,
      draft,
      dutyTypes,
      students,
      filter,
      roundWindow,
      fairnessWindow,
      fairnessSort,
      groupBy,
      localeBundle,
    ],
  );

  const highlightedDuty = useMemo(
    () =>
      highlightedDutyTypeId === null
        ? null
        : (dutyTypes.find((d) => d.id === highlightedDutyTypeId) ?? null),
    [dutyTypes, highlightedDutyTypeId],
  );

  const toggleHighlight = useCallback((dutyTypeId: number) => {
    setHighlightedDutyTypeId((current) => (current === dutyTypeId ? null : dutyTypeId));
  }, []);

  const clearHighlight = useCallback(() => {
    setHighlightedDutyTypeId(null);
  }, []);

  return {
    localeBundle,
    isWideDesktop,
    // Toolbar filters
    filter,
    groupId,
    setGroupId,
    search,
    setSearch,
    unassignedOnly,
    setUnassignedOnly,
    showInactive,
    setShowInactive,
    // Matrix & Fairness panel state
    roundWindow,
    setRoundWindow,
    highlightedDutyTypeId,
    highlightedDuty,
    toggleHighlight,
    clearHighlight,
    fairnessOpen,
    setFairnessOpen,
    fairnessPinned,
    setFairnessPinned,
    isFairnessPinned,
    fairnessWindow,
    setFairnessWindow,
    fairnessSort,
    setFairnessSort,
    // Projected read models (from one projection pass)
    ...workspace,
  };
}
