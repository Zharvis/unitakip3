"use client";

import { useMemo } from "react";
import { Check, Pencil } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { usePageAction } from "@/components/page-actions";
import { Toast } from "@/components/toast";
import { Card, Empty, PageHeader } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { callAction } from "@/lib/call-action";
import type { Cycle } from "@/lib/cycles";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { RollCallTitle } from "@/modules/attendance/lists";
import type { Levels } from "@/modules/attendance/rate";
import type { ReportMatrix as ReportMatrixData, ReportSection } from "@/modules/attendance/report-model";
import { conflictDetails, diff, isEditing, pendingCount, shownPhase } from "@/modules/attendance/report-matrix-edit";
import type { Period, ReportSort, ReportView } from "@/modules/attendance/report-period";
import { saveReportMatrixEdits } from "./actions";
import { ReportEditConfirmDialog } from "./report-edit-confirm-dialog";
import { ReportExportMenu } from "./report-export-menu";
import { useReportFilters } from "./report-filters";
import { ReportMatrix } from "./report-matrix";
import { useReportEditSession } from "./use-report-edit-session";

type Props = {
  filters: { period: Period; titleId: number | null; groupId: number | null; groupPublicId: string | null; sort: ReportSort };
  nowIso: string;
  view: ReportView;
  cycles: readonly Cycle[];
  titles: readonly RollCallTitle[];
  groups: readonly { id: number; publicId: string; name: string; color: string | null; kind: GroupKind }[];
  levels: Levels;
  hasRows: boolean;
  sections: readonly ReportSection[];
  headed: boolean;
  overallAverage: number | null;
  matrix: ReportMatrixData;
  /** Each Roll call column's rate before any edit. */
  rollCallRates: Readonly<Record<number, number | null>>;
  selectedGroupName: string | null;
  selectedTitleName: string | null;
  summarySlot: React.ReactNode;
};

/**
 * Client shell for the Attendance Report: the header Edit / Cancel / Save controls, the confirmation
 * and discard popups and the toast over the Report's edit session (`useReportEditSession`).
 */
export function ReportClient({
  filters,
  nowIso,
  view,
  cycles,
  titles,
  groups,
  levels,
  hasRows,
  sections,
  headed,
  overallAverage,
  matrix,
  rollCallRates,
  selectedGroupName,
  selectedTitleName,
  summarySlot,
}: Props) {
  const { t } = useI18n();
  const canEditMatrix = view === "matrix" && hasRows && matrix.rollCalls.length > 0;
  const filterKey = `${filters.period.from}:${filters.period.to}:${filters.titleId ?? ""}:${filters.groupId ?? ""}:${filters.sort}:${view}`;

  const edit = useReportEditSession(matrix, sections, { filterKey, save: (edits) => callAction(() => saveReportMatrixEdits(edits)) });
  const { session } = edit;
  const { phase } = session;
  const editing = isEditing(session);
  // A discard question asked over the confirmation keeps it open underneath.
  const shown = shownPhase(session);
  const saving = shown.kind === "saving";
  const popupOpen = shown.kind === "confirming" || saving || shown.kind === "conflict";

  const markById = useMemo(() => new Map(matrix.marks.map((m) => [m.id, m])), [matrix.marks]);
  const pending = useMemo(() => pendingCount(session), [session]);
  const changes = useMemo(() => (popupOpen ? diff(session) : null), [popupOpen, session]);

  const enterEditMode = () => {
    if (canEditMatrix) edit.enter();
  };

  // On a phone Edit is a page action, the main one; Cancel and Save stay in the header while editing.
  usePageAction(
    canEditMatrix && !editing ? { key: "edit", label: t("common.edit"), icon: <Pencil />, order: 0, run: enterEditMode } : null,
  );

  const { button: filtersButton, pills: filterPills } = useReportFilters({
    period: filters.period,
    nowIso,
    titleId: filters.titleId,
    groupPublicId: filters.groupPublicId,
    sort: filters.sort,
    view,
    cycles,
    titles,
    groups,
    onBeforeNavigate: edit.beforeNavigate,
  });

  return (
    <>
      <PageHeader title={t("attendance.report.title")}>
        <div className="flex flex-wrap items-center gap-2">
          {view === "matrix" && (
            <>
              <ReportExportMenu
                matrix={matrix}
                sections={sections}
                headed={headed}
                levels={levels}
                overallAverage={overallAverage}
                rollCallRates={rollCallRates}
                period={filters.period}
                sort={filters.sort}
                groupName={selectedGroupName}
                titleName={selectedTitleName}
                disabled={!canEditMatrix || editing}
              />
              {canEditMatrix && !editing && (
                <Button variant="secondary" className="max-md:hidden" onClick={enterEditMode}>
                  <Pencil aria-hidden />
                  {t("common.edit")}
                </Button>
              )}
              {canEditMatrix && editing && (
                <>
                  <Button variant="ghost" disabled={saving} onClick={edit.exit}>
                    {t("common.cancel")}
                  </Button>
                  <Button variant="primary" disabled={pending === 0 || saving} onClick={edit.openConfirm}>
                    <Check aria-hidden />
                    {t("attendance.report.saveChanges", { count: pending })}
                  </Button>
                </>
              )}
            </>
          )}
          {filtersButton}
        </div>
      </PageHeader>

      <div className="flex flex-col gap-4">
        {filterPills}

        {!hasRows ? (
          <Card>
            <Empty>{t("attendance.report.empty")}</Empty>
          </Card>
        ) : view === "matrix" && matrix.rollCalls.length > 0 ? (
          <ReportMatrix
            session={session}
            headed={headed}
            levels={levels}
            overallAverage={overallAverage}
            rollCallRates={rollCallRates}
            period={filters.period}
            titleId={filters.titleId}
            onSelectCell={edit.selectCell}
            onApplyMark={edit.applyMark}
            onCellKey={edit.cellKey}
          />
        ) : (
          summarySlot
        )}
      </div>

      {changes && (
        <ReportEditConfirmDialog
          diff={changes}
          conflicts={conflictDetails(session)}
          markById={markById}
          saving={saving}
          error={session.saveError}
          onClose={edit.closeConfirm}
          onConfirm={() => void edit.confirmSave()}
          onReload={edit.reload}
        />
      )}

      {phase.kind === "discarding" && (
        <Dialog title={t("attendance.report.discardTitle")} onClose={edit.keepEditing}>
          <p className="text-sm text-mute">{t("attendance.report.discardBody", { count: pending })}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="danger" onClick={edit.confirmDiscard}>
              {t("attendance.report.discardChanges")}
            </Button>
            <Button variant="primary" data-autofocus onClick={edit.keepEditing}>
              {t("attendance.report.keepEditing")}
            </Button>
          </div>
        </Dialog>
      )}

      <Toast toast={edit.toast} onClose={edit.dismissToast} />
    </>
  );
}
