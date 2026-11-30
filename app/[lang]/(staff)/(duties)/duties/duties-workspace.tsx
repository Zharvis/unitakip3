"use client";

import { useMemo, useState } from "react";
import { LayoutList, Scale } from "lucide-react";
import { Badge, Card, Empty, btn } from "@/components/ui";
import { BREAKPOINT, useMediaQuery } from "@/lib/device";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { publishedRoundToSource } from "@/modules/duties/current-round-model";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import {
  DEFAULT_FAIRNESS_WINDOW,
  buildFairnessTally,
  type FairnessSort,
  type FairnessWindow,
} from "@/modules/duties/fairness-model";
import type { DutyPlanStudent } from "@/modules/duties/plans-model";
import {
  buildCoverage,
  buildRoundMatrix,
  toggleHighlightedDutyType,
  type PublishedRound,
  type RoundMatrixColumn,
  type RoundWindow,
} from "@/modules/duties/spreadsheet-model";
import { CoveragePanel } from "./coverage-panel";
import { CurrentRoundView } from "./current-round-view";
import { DutiesDrawer } from "./duties-drawer";
import { DutiesToolbar } from "./duties-toolbar";
import { FairnessDrawer, PinnedFairnessAside } from "./fairness-drawer";
import { HighlightBanner } from "./highlight-banner";
import { RoundMatrix } from "./round-matrix";

type PrimaryView = "matrix" | "currentRound";

/**
 * Staff `/duties` spreadsheet workspace: opens on the Round Matrix with a primary switch to the
 * Current Round readout (or click any published round column header to inspect that round), shared
 * toolbar filters, and on-demand Coverage (`Verteilung`) and Fairness Tally drawers (Fairness
 * pinnable side-by-side on wide desktop screens).
 */
export function DutiesWorkspace({
  rounds,
  dutyTypes,
  students,
  groups,
}: {
  rounds: readonly PublishedRound[];
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  groups: readonly { id: number; name: string; kind: GroupKind }[];
}) {
  const { locale, settings, t, f } = useI18n();
  const isWideDesktop = useMediaQuery(BREAKPOINT.xl);

  const [view, setView] = useState<PrimaryView>("matrix");
  const [selectedRoundId, setSelectedRoundId] = useState<number | null>(null);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [roundWindow, setRoundWindow] = useState<RoundWindow>("recent");
  const [highlightedDutyTypeId, setHighlightedDutyTypeId] = useState<number | null>(null);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [fairnessOpen, setFairnessOpen] = useState(false);
  const [fairnessPinned, setFairnessPinned] = useState(false);
  const [fairnessWindow, setFairnessWindow] = useState<FairnessWindow>(DEFAULT_FAIRNESS_WINDOW);
  const [fairnessSort, setFairnessSort] = useState<FairnessSort>(null);

  const isFairnessPinned = fairnessOpen && fairnessPinned && isWideDesktop;

  const activeRound = useMemo(
    () => rounds.find((r) => r.plan.status === "active") ?? null,
    [rounds],
  );

  const selectedRound = useMemo(() => {
    if (selectedRoundId !== null) {
      const match = rounds.find((r) => r.plan.id === selectedRoundId);
      if (match) return match;
    }
    return activeRound ?? rounds[rounds.length - 1] ?? null;
  }, [rounds, selectedRoundId, activeRound]);

  const currentRoundSource = useMemo(
    () => (selectedRound ? publishedRoundToSource(selectedRound) : null),
    [selectedRound],
  );

  const isViewingHistorical = Boolean(
    selectedRound && activeRound && selectedRound.plan.id !== activeRound.plan.id,
  );

  const filter = useMemo(
    () => ({ groupId, search, unassignedOnly, showInactive }),
    [groupId, search, unassignedOnly, showInactive],
  );

  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const compareNames = useMemo(
    () => (a: DutyPlanStudent, b: DutyPlanStudent) =>
      f.compare(
        t("common.sortName", { first: a.firstName, last: a.lastName }),
        t("common.sortName", { first: b.firstName, last: b.lastName }),
      ),
    [f, t],
  );

  const fullName = useMemo(
    () => (s: DutyPlanStudent) => t("common.fullName", { first: s.firstName, last: s.lastName }),
    [t],
  );

  const matrix = useMemo(
    () =>
      buildRoundMatrix({
        rounds,
        dutyTypes,
        students,
        filter,
        window: roundWindow,
        compareNames,
        formatFullName: fullName,
        formatDate: f.date,
        formatNumber: f.number,
        dateFormat: settings.dateFormat,
        locale,
      }),
    [
      rounds,
      dutyTypes,
      students,
      filter,
      roundWindow,
      compareNames,
      fullName,
      f.date,
      f.number,
      settings.dateFormat,
      locale,
    ],
  );

  const coverage = useMemo(
    () => buildCoverage(dutyTypes, activeRound?.assignments ?? [], studentsById),
    [dutyTypes, activeRound, studentsById],
  );

  const fairnessTally = useMemo(
    () =>
      buildFairnessTally({
        rounds,
        dutyTypes,
        students,
        filter,
        window: fairnessWindow,
        sort: fairnessSort,
        compareNames,
        formatFullName: fullName,
        locale,
      }),
    [
      rounds,
      dutyTypes,
      students,
      filter,
      fairnessWindow,
      fairnessSort,
      compareNames,
      fullName,
      locale,
    ],
  );

  const highlightedDuty = useMemo(
    () =>
      highlightedDutyTypeId === null
        ? null
        : (dutyTypes.find((d) => d.id === highlightedDutyTypeId) ?? null),
    [dutyTypes, highlightedDutyTypeId],
  );

  const handleToggleHighlight = (dutyTypeId: number) => {
    setHighlightedDutyTypeId((current) => toggleHighlightedDutyType(current, dutyTypeId));
  };

  const handleSelectRound = (column: RoundMatrixColumn) => {
    setSelectedRoundId(column.planId);
    setView("currentRound");
  };

  const handleReturnToActive = () => {
    setSelectedRoundId(null);
  };

  const handleOpenCoverage = () => {
    if (!isFairnessPinned) setFairnessOpen(false);
    setCoverageOpen(true);
  };

  const handleToggleFairness = () => {
    setFairnessOpen((open) => {
      if (!open) setCoverageOpen(false);
      return !open;
    });
  };

  const segmentClass = (active: boolean) =>
    `cursor-pointer rounded-full px-3.5 py-1.5 text-sm transition-all ${
      active
        ? "bg-surface font-bold text-ink-strong shadow-[var(--shadow-card)]"
        : "font-semibold text-mute hover:text-ink"
    }`;

  return (
    <div className="flex flex-col gap-4">
      <DutiesToolbar
        groups={groups}
        groupId={groupId}
        onGroupChange={setGroupId}
        search={search}
        onSearchChange={setSearch}
        unassignedOnly={unassignedOnly}
        onUnassignedOnlyChange={setUnassignedOnly}
        showInactive={showInactive}
        onShowInactiveChange={setShowInactive}
        leadingSlot={
          <div
            role="tablist"
            aria-label={t("duties.views.label")}
            className="inline-flex rounded-full bg-sunken p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "matrix"}
              onClick={() => {
                setView("matrix");
                setSelectedRoundId(null);
              }}
              className={segmentClass(view === "matrix")}
            >
              {t("duties.matrix.title")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "currentRound"}
              onClick={() => setView("currentRound")}
              className={segmentClass(view === "currentRound")}
            >
              {t("duties.currentRound.tabLabel")}
            </button>
          </div>
        }
        actions={
          <>
            <button
              type="button"
              onClick={handleOpenCoverage}
              aria-expanded={coverageOpen}
              className={btn.secondary}
            >
              <LayoutList aria-hidden />
              <span>{t("duties.coverage.openButton")}</span>
              {coverage.unassignedCount > 0 && (
                <Badge tone="warn">{f.number(coverage.unassignedCount)}</Badge>
              )}
            </button>
            <button
              type="button"
              onClick={handleToggleFairness}
              aria-expanded={fairnessOpen}
              className={`${btn.secondary} ${
                fairnessOpen ? "!bg-pine-soft !text-pine hover:!bg-pine-soft-hover" : ""
              }`}
            >
              <Scale aria-hidden />
              <span>{t("duties.fairness.openButton")}</span>
            </button>
          </>
        }
      />

      {view === "matrix" && highlightedDuty && (
        <HighlightBanner
          duty={highlightedDuty}
          onClear={() => setHighlightedDutyTypeId(null)}
        />
      )}

      <div
        className={
          isFairnessPinned
            ? "grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(24rem,34rem)] xl:items-start print:block"
            : ""
        }
      >
        <div className="min-w-0">
          {view === "matrix" ? (
            <RoundMatrix
              matrix={matrix}
              highlightedDutyTypeId={highlightedDutyTypeId}
              window={roundWindow}
              onWindowChange={setRoundWindow}
              onSelectRound={handleSelectRound}
            />
          ) : currentRoundSource ? (
            <CurrentRoundView
              round={currentRoundSource}
              unassignedTargetAssignments={activeRound?.assignments}
              dutyTypes={dutyTypes}
              students={students}
              filter={filter}
              isHistorical={isViewingHistorical}
              onReturnToActive={handleReturnToActive}
            />
          ) : (
            <Card>
              <Empty>{t("duties.currentRound.noRoundSelected")}</Empty>
            </Card>
          )}
        </div>

        {isFairnessPinned && (
          <PinnedFairnessAside
            tally={fairnessTally}
            window={fairnessWindow}
            onWindowChange={setFairnessWindow}
            sort={fairnessSort}
            onSortChange={setFairnessSort}
            highlightedDutyTypeId={highlightedDutyTypeId}
            onUnpin={() => setFairnessPinned(false)}
            onClose={() => setFairnessOpen(false)}
          />
        )}
      </div>

      {coverageOpen && (
        <DutiesDrawer
          title={t("duties.coverage.title")}
          onClose={() => setCoverageOpen(false)}
        >
          <CoveragePanel
            coverage={coverage}
            highlightedDutyTypeId={highlightedDutyTypeId}
            onToggleHighlight={handleToggleHighlight}
            onClearHighlight={() => setHighlightedDutyTypeId(null)}
          />
        </DutiesDrawer>
      )}

      {fairnessOpen && !isFairnessPinned && (
        <FairnessDrawer
          tally={fairnessTally}
          window={fairnessWindow}
          onWindowChange={setFairnessWindow}
          sort={fairnessSort}
          onSortChange={setFairnessSort}
          highlightedDutyTypeId={highlightedDutyTypeId}
          canPin={isWideDesktop}
          onPin={() => setFairnessPinned(true)}
          onClose={() => setFairnessOpen(false)}
        />
      )}
    </div>
  );
}
