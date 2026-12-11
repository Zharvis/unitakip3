"use client";

import { useMemo, useState } from "react";
import { LayoutList, Scale } from "lucide-react";
import { Badge, Card, Empty, btn } from "@/components/ui";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DutyPlanStudent, PublishedRound } from "@/modules/duties/plans-model";
import type { RoundMatrixColumn, RoundSource } from "@/modules/duties/workspace-model";
import { CoveragePanel } from "./coverage-panel";
import { CurrentRoundView } from "./current-round-view";
import { DutiesDrawer } from "./duties-drawer";
import { DutiesToolbar } from "./duties-toolbar";
import { FairnessDrawer, PinnedFairnessAside } from "./fairness-drawer";
import { HighlightBanner } from "./highlight-banner";
import { RoundMatrix } from "./round-matrix";
import { useDutiesWorkspace } from "./use-duties-workspace";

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
  groups: readonly { id: number; publicId: string; name: string; kind: GroupKind; color: string | null }[];
}) {
  const { t, f } = useI18n();
  const [view, setView] = useState<PrimaryView>("matrix");
  const [selectedRoundId, setSelectedRoundId] = useState<number | null>(null);
  const [coverageOpen, setCoverageOpen] = useState(false);

  const ws = useDutiesWorkspace({ rounds, dutyTypes, students, groupBy: groups });

  const selectedRound = useMemo(() => {
    if (selectedRoundId !== null) {
      const match = rounds.find((r) => r.plan.id === selectedRoundId);
      if (match) return match;
    }
    return ws.activeRound ?? rounds[rounds.length - 1] ?? null;
  }, [rounds, selectedRoundId, ws.activeRound]);

  const currentRoundSource = useMemo<RoundSource | null>(
    () =>
      selectedRound
        ? {
            kind: selectedRound.plan.status === "active" ? "active" : "archived",
            plan: selectedRound.plan,
            roundNumber: selectedRound.roundNumber,
            assignments: selectedRound.assignments,
          }
        : null,
    [selectedRound],
  );

  const isViewingHistorical = Boolean(
    selectedRound && ws.activeRound && selectedRound.plan.id !== ws.activeRound.plan.id,
  );

  const handleSelectRound = (column: RoundMatrixColumn) => {
    setSelectedRoundId(column.planId);
    setView("currentRound");
  };

  const handleReturnToActive = () => {
    setSelectedRoundId(null);
  };

  const handleOpenCoverage = () => {
    if (!ws.isFairnessPinned) ws.setFairnessOpen(false);
    setCoverageOpen(true);
  };

  const handleToggleFairness = () => {
    ws.setFairnessOpen((open) => {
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
        groupId={ws.groupId}
        onGroupChange={ws.setGroupId}
        search={ws.search}
        onSearchChange={ws.setSearch}
        unassignedOnly={ws.unassignedOnly}
        onUnassignedOnlyChange={ws.setUnassignedOnly}
        showInactive={ws.showInactive}
        onShowInactiveChange={ws.setShowInactive}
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
              {ws.coverage.unassignedCount > 0 && (
                <Badge tone="warn">{f.number(ws.coverage.unassignedCount)}</Badge>
              )}
            </button>
            <button
              type="button"
              onClick={handleToggleFairness}
              aria-expanded={ws.fairnessOpen}
              className={`${btn.secondary} ${
                ws.fairnessOpen ? "!bg-pine-soft !text-pine hover:!bg-pine-soft-hover" : ""
              }`}
            >
              <Scale aria-hidden />
              <span>{t("duties.fairness.openButton")}</span>
            </button>
          </>
        }
      />

      {view === "matrix" && ws.highlightedDuty && (
        <HighlightBanner duty={ws.highlightedDuty} onClear={ws.clearHighlight} />
      )}

      <div
        className={
          ws.isFairnessPinned
            ? "grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(24rem,34rem)] xl:items-start print:block"
            : ""
        }
      >
        <div className="min-w-0">
          {view === "matrix" ? (
            <RoundMatrix
              matrix={ws.matrix}
              highlightedDutyTypeId={ws.highlightedDutyTypeId}
              window={ws.roundWindow}
              onWindowChange={ws.setRoundWindow}
              onSelectRound={handleSelectRound}
            />
          ) : currentRoundSource ? (
            <CurrentRoundView
              round={currentRoundSource}
              unassignedTargetAssignments={ws.activeRound?.assignments}
              dutyTypes={dutyTypes}
              students={students}
              groups={groups}
              filter={ws.filter}
              isHistorical={isViewingHistorical}
              onReturnToActive={handleReturnToActive}
            />
          ) : (
            <Card>
              <Empty>{t("duties.currentRound.noRoundSelected")}</Empty>
            </Card>
          )}
        </div>

        {ws.isFairnessPinned && (
          <PinnedFairnessAside
            tally={ws.fairness}
            window={ws.fairnessWindow}
            onWindowChange={ws.setFairnessWindow}
            sort={ws.fairnessSort}
            onSortChange={ws.setFairnessSort}
            highlightedDutyTypeId={ws.highlightedDutyTypeId}
            onUnpin={() => ws.setFairnessPinned(false)}
            onClose={() => ws.setFairnessOpen(false)}
          />
        )}
      </div>

      {coverageOpen && (
        <DutiesDrawer
          title={t("duties.coverage.title")}
          onClose={() => setCoverageOpen(false)}
        >
          <CoveragePanel
            coverage={ws.coverage}
            highlightedDutyTypeId={ws.highlightedDutyTypeId}
            onToggleHighlight={ws.toggleHighlight}
            onClearHighlight={ws.clearHighlight}
          />
        </DutiesDrawer>
      )}

      {ws.fairnessOpen && !ws.isFairnessPinned && (
        <FairnessDrawer
          tally={ws.fairness}
          window={ws.fairnessWindow}
          onWindowChange={ws.setFairnessWindow}
          sort={ws.fairnessSort}
          onSortChange={ws.setFairnessSort}
          highlightedDutyTypeId={ws.highlightedDutyTypeId}
          canPin={ws.isWideDesktop}
          onPin={() => ws.setFairnessPinned(true)}
          onClose={() => ws.setFairnessOpen(false)}
        />
      )}
    </div>
  );
}
