"use client";

import { useRouter } from "next/navigation";
import type { GroupKind } from "@/lib/group-kind";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DraftRoundColumn, DutyPlanStudent, PublishedRound } from "@/modules/duties/plans-model";
import { RoundMatrix } from "../round-matrix";
import { useDutiesWorkspace } from "../use-duties-workspace";

/**
 * The Round matrix on `/duties/archive`: every published (and Planned) round side by side. A round's
 * header opens it: the active round on `/duties` (its detail page is only for archived plans), an
 * archived one on `/duties/[id]`.
 */
export function ArchiveMatrix({
  rounds,
  planned,
  dutyTypes,
  students,
  groups,
}: {
  rounds: readonly PublishedRound[];
  planned?: readonly DraftRoundColumn[];
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  groups: readonly { id: number; publicId: string; name: string; kind: GroupKind; color: string | null }[];
}) {
  const router = useRouter();
  const ws = useDutiesWorkspace({ rounds, planned, dutyTypes, students, groupBy: groups });

  return (
    <RoundMatrix
      matrix={ws.matrix}
      highlightedDutyTypeId={null}
      window={ws.roundWindow}
      onWindowChange={ws.setRoundWindow}
      onSelectRound={(column) => {
        const round = rounds.find((r) => r.plan.id === column.planId);
        if (!round) return;
        router.push(round.plan.status === "active" ? "/duties" : `/duties/${round.plan.publicId}`);
      }}
    />
  );
}
