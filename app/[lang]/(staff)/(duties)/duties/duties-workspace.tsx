"use client";

import { useMemo, useState } from "react";
import { LayoutList, X } from "lucide-react";
import { Badge, btn } from "@/components/ui";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DutyPlanStudent } from "@/modules/duties/plans-model";
import {
  buildCoverage,
  buildRoundMatrix,
  toggleHighlightedDutyType,
  type PublishedRound,
  type RoundWindow,
} from "@/modules/duties/spreadsheet-model";
import { CoveragePanel } from "./coverage-panel";
import { DutiesDrawer } from "./duties-drawer";
import { DutiesToolbar } from "./duties-toolbar";
import { RoundMatrix } from "./round-matrix";

/**
 * Staff `/duties` spreadsheet workspace: opens on the Round Matrix with shared toolbar filters
 * and an on-demand Coverage (`Verteilung`) fly-in drawer with click-to-highlight across rounds.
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
  const [groupId, setGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [roundWindow, setRoundWindow] = useState<RoundWindow>("recent");
  const [highlightedDutyTypeId, setHighlightedDutyTypeId] = useState<number | null>(null);
  const [coverageOpen, setCoverageOpen] = useState(false);

  const activeRound = useMemo(
    () => rounds.find((r) => r.plan.status === "active") ?? null,
    [rounds],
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
        filter: { groupId, search, unassignedOnly, showInactive },
        window: roundWindow,
        compareNames,
        formatFullName: fullName,
        formatDate: f.date,
        dateFormat: settings.dateFormat,
        locale,
      }),
    [
      rounds,
      dutyTypes,
      students,
      groupId,
      search,
      unassignedOnly,
      showInactive,
      roundWindow,
      compareNames,
      fullName,
      f.date,
      settings.dateFormat,
      locale,
    ],
  );

  const coverage = useMemo(
    () => buildCoverage(dutyTypes, activeRound?.assignments ?? [], studentsById),
    [dutyTypes, activeRound, studentsById],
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
        actions={
          <button
            type="button"
            onClick={() => setCoverageOpen(true)}
            aria-expanded={coverageOpen}
            className={btn.secondary}
          >
            <LayoutList aria-hidden />
            <span>{t("duties.coverage.openButton")}</span>
            {coverage.unassignedCount > 0 && (
              <Badge tone="warn">{f.number(coverage.unassignedCount)}</Badge>
            )}
          </button>
        }
      />

      {highlightedDuty && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-pine-soft px-3.5 py-2 text-xs font-semibold text-pine">
          <span>
            {t("duties.matrix.highlightedBanner", {
              code: highlightedDuty.code,
              name: highlightedDuty.name,
            })}
          </span>
          <button
            type="button"
            onClick={() => setHighlightedDutyTypeId(null)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold text-pine hover:bg-pine-soft-hover"
          >
            <X className="size-3.5" aria-hidden />
            <span>{t("duties.matrix.clearHighlight")}</span>
          </button>
        </div>
      )}

      <RoundMatrix
        matrix={matrix}
        highlightedDutyTypeId={highlightedDutyTypeId}
        window={roundWindow}
        onWindowChange={setRoundWindow}
      />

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
    </div>
  );
}
