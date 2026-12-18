"use client";

import { useMemo, useState } from "react";
import { Printer } from "lucide-react";
import { usePageAction } from "@/components/page-actions";
import { Card, Empty } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DutyPlanStudent, PublishedRound } from "@/modules/duties/plans-model";
import type { DutiesFilter, RoundSource } from "@/modules/duties/workspace-model";
import { CurrentRoundView } from "./current-round-view";
import { DutiesFilters } from "./duties-filters";

/**
 * Staff `/duties`: the Current round readout of the active round (the newest round when none is
 * active). The Round matrix lives on `/duties/archive`; the Fairness tally on `/duties/draft`. The
 * page's header already names the active plan, so the readout leaves the title to the printed sheet.
 */
export function DutiesWorkspace({
  facilityName,
  rounds,
  dutyTypes,
  students,
  groups,
}: {
  /** Heads the printed sheet. */
  facilityName: string | null;
  rounds: readonly PublishedRound[];
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  groups: readonly { id: number; publicId: string; name: string; kind: GroupKind; color: string | null }[];
}) {
  const { t } = useI18n();
  const [groupId, setGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const filter = useMemo<DutiesFilter>(
    () => ({ groupId, search, unassignedOnly, showInactive }),
    [groupId, search, unassignedOnly, showInactive],
  );

  const round = rounds.find((r) => r.plan.status === "active") ?? rounds.at(-1) ?? null;
  const source = useMemo<RoundSource | null>(
    () =>
      round && {
        kind: round.plan.status === "active" ? "active" : "archived",
        plan: round.plan,
        roundNumber: round.roundNumber,
        assignments: round.assignments,
      },
    [round],
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Filters and Print: icon buttons from `md` up, page actions on a phone (the dialog is the filters' own). */}
      <div className="flex justify-end gap-2 print:hidden max-md:contents">
        <DutiesFilters
          groups={groups}
          groupId={groupId}
          onGroupChange={setGroupId}
          search={search}
          onSearchChange={setSearch}
          unassignedOnly={unassignedOnly}
          onUnassignedOnlyChange={setUnassignedOnly}
          showInactive={showInactive}
          onShowInactiveChange={setShowInactive}
        />
        {source && <PrintButton />}
      </div>
      {source ? (
        <CurrentRoundView
          round={source}
          dutyTypes={dutyTypes}
          students={students}
          groups={groups}
          filter={filter}
          facilityName={facilityName}
          headingPrintOnly={source.kind === "active"}
        />
      ) : (
        <Card>
          <Empty>{t("duties.currentRound.noRoundSelected")}</Empty>
        </Card>
      )}
    </div>
  );
}

/** Prints the round sheet: an icon button from `md` up, a "Print" page action on a phone. */
function PrintButton() {
  const { t } = useI18n();
  const print = () => window.print();
  usePageAction({ key: "print", label: t("duties.currentRound.print"), icon: <Printer />, order: 3, run: print });
  return (
    <Tip label={t("duties.currentRound.print")}>
      <Button variant="secondary" onClick={print} className="max-md:hidden">
        <Printer aria-hidden />
        <span className="sr-only">{t("duties.currentRound.print")}</span>
      </Button>
    </Tip>
  );
}
