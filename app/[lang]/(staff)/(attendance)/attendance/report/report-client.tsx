"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Pencil } from "lucide-react";
import { Toast, type ToastState } from "@/components/toast";
import { btn, Card, Empty, PageHeader } from "@/components/ui";
import type { Cycle } from "@/lib/cycles";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { RollCallTitle } from "@/modules/attendance/lists";
import type { Levels } from "@/modules/attendance/rate";
import type { ReportSection } from "@/modules/attendance/report";
import type { ReportMatrix as ReportMatrixData } from "@/modules/attendance/report-matrix";
import {
  applyCellMark,
  buildBatchEditsPayload,
  buildEditDiff,
  createEditSession,
  pendingEditCount,
  redoEdit,
  undoEdit,
  type MatrixCellCoord,
  type MatrixEditSession,
} from "@/modules/attendance/report-matrix-edit";
import type { Period, ReportSort, ReportView } from "@/modules/attendance/report-period";
import type { BatchMarkConflict } from "@/modules/attendance/roll-calls";
import { saveReportMatrixEdits } from "./actions";
import { ReportEditConfirmDialog } from "./report-edit-confirm-dialog";
import { ReportExportMenu } from "./report-export-menu";
import { ReportFilters } from "./report-filters";
import { ReportMatrix } from "./report-matrix";

type Props = {
  filters: { period: Period; titleId: number | null; groupId: number | null; sort: ReportSort };
  nowIso: string;
  view: ReportView;
  cycles: readonly Cycle[];
  titles: readonly RollCallTitle[];
  groups: readonly { id: number; name: string; color: string | null; kind: GroupKind }[];
  levels: Levels;
  hasRows: boolean;
  sections: readonly ReportSection[];
  headed: boolean;
  overallAverage: number | null;
  matrix: ReportMatrixData;
  selectedGroupName: string | null;
  selectedTitleName: string | null;
  summarySlot: React.ReactNode;
};

/**
 * Client shell for the Attendance Report: owns matrix Edit mode state, header Edit / Cancel / Save
 * controls, confirmation popup, atomic save invocation, and feedback toast.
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
  selectedGroupName,
  selectedTitleName,
  summarySlot,
}: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const canEditMatrix = view === "matrix" && hasRows && matrix.rollCalls.length > 0;
  const filterKey = `${filters.period.from}:${filters.period.to}:${filters.titleId ?? ""}:${filters.groupId ?? ""}:${filters.sort}:${view}`;

  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  const [session, setSession] = useState<MatrixEditSession>(() =>
    createEditSession(matrix, sections, false),
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<BatchMarkConflict[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastIdRef = useRef(0);

  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setSession(createEditSession(matrix, sections, false));
    setConfirmOpen(false);
    setSaveError(null);
    setConflicts([]);
  }

  const markById = useMemo(() => new Map(matrix.marks.map((m) => [m.id, m])), [matrix.marks]);
  const pendingCount = useMemo(
    () => (session.isEditing ? pendingEditCount(matrix, session.overrides) : 0),
    [matrix, session.isEditing, session.overrides],
  );
  const diff = useMemo(
    () => (confirmOpen ? buildEditDiff(matrix, sections, session.overrides) : { totalChanges: 0, rollCalls: [] }),
    [confirmOpen, matrix, sections, session.overrides],
  );

  const showToast = (tone: ToastState["tone"], text: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, tone, text });
  };

  const enterEditMode = () => {
    if (!canEditMatrix) return;
    setSaveError(null);
    setConflicts([]);
    setSession(createEditSession(matrix, sections, true));
  };

  const cancelEditMode = useCallback(() => {
    setConfirmOpen(false);
    setSaveError(null);
    setConflicts([]);
    setSession(createEditSession(matrix, sections, false));
  }, [matrix, sections]);

  const handleUndo = () => {
    setSession((prev) => undoEdit(matrix, prev));
  };

  const handleRedo = () => {
    setSession((prev) => redoEdit(matrix, prev));
  };

  useEffect(() => {
    if (!session.isEditing || confirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.matches("input, textarea, select") ||
          target.closest("dialog, [role='dialog']"))
      ) {
        return;
      }
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z" && !e.shiftKey) {
        e.preventDefault();
        setSession((prev) => undoEdit(matrix, prev));
      } else if (mod && ((key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey))) {
        e.preventDefault();
        setSession((prev) => redoEdit(matrix, prev));
      } else if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        cancelEditMode();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelEditMode, confirmOpen, matrix, session.isEditing]);

  const handleSelectCell = (coord: MatrixCellCoord) => {
    setSession((prev) => (prev.isEditing ? { ...prev, selectedCell: coord } : prev));
  };

  const handleApplyMark = (markId: number | null) => {
    setSession((prev) => {
      if (!prev.isEditing || !prev.selectedCell) return prev;
      return applyCellMark(matrix, prev, prev.selectedCell, markId);
    });
  };

  const openConfirm = () => {
    if (pendingCount === 0) return;
    setSaveError(null);
    setConflicts([]);
    setConfirmOpen(true);
  };

  const handleConfirmSave = async () => {
    const edits = buildBatchEditsPayload(matrix, session.overrides);
    if (edits.length === 0) {
      setConfirmOpen(false);
      return;
    }

    setSaving(true);
    setSaveError(null);
    setConflicts([]);
    try {
      const res = await saveReportMatrixEdits(edits);
      if (res.ok) {
        setConfirmOpen(false);
        setSession(createEditSession(matrix, sections, false));
        showToast("ok", t("attendance.report.savedToast", { count: edits.length }));
      } else if ("conflicts" in res) {
        setConflicts(res.conflicts);
      } else {
        setSaveError(t.message(res.error));
      }
    } catch {
      setSaveError(t("errors.generic"));
    } finally {
      setSaving(false);
    }
  };

  const handleReloadAfterConflict = () => {
    setConfirmOpen(false);
    setConflicts([]);
    setSaveError(null);
    setSession(createEditSession(matrix, sections, false));
    router.refresh();
  };

  return (
    <>
      <PageHeader title={t("attendance.report.title")}>
        {view === "matrix" && (
          <div className="flex flex-wrap items-center gap-2">
            <ReportExportMenu
              matrix={matrix}
              sections={sections}
              headed={headed}
              levels={levels}
              overallAverage={overallAverage}
              period={filters.period}
              sort={filters.sort}
              groupName={selectedGroupName}
              titleName={selectedTitleName}
              disabled={!canEditMatrix || session.isEditing}
            />
            {canEditMatrix && !session.isEditing && (
              <button type="button" onClick={enterEditMode} className={btn.secondary}>
                <Pencil aria-hidden />
                {t("common.edit")}
              </button>
            )}
            {canEditMatrix && session.isEditing && (
              <>
                <button type="button" disabled={saving} onClick={cancelEditMode} className={btn.ghost}>
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  disabled={pendingCount === 0 || saving}
                  onClick={openConfirm}
                  className={btn.primary}
                >
                  <Check aria-hidden />
                  {t("attendance.report.saveChanges", { count: pendingCount })}
                </button>
              </>
            )}
          </div>
        )}
      </PageHeader>

      <div className="flex flex-col gap-4">
        <p className="text-sm text-mute">{t("attendance.report.note")}</p>
        <ReportFilters
          period={filters.period}
          nowIso={nowIso}
          titleId={filters.titleId}
          groupId={filters.groupId}
          sort={filters.sort}
          view={view}
          cycles={cycles}
          titles={titles}
          groups={groups}
        />

        {!hasRows ? (
          <Card>
            <Empty>{t("attendance.report.empty")}</Empty>
          </Card>
        ) : view === "matrix" && matrix.rollCalls.length > 0 ? (
          <ReportMatrix
            matrix={matrix}
            sections={sections}
            headed={headed}
            levels={levels}
            overallAverage={overallAverage}
            period={filters.period}
            titleId={filters.titleId}
            isEditing={session.isEditing}
            selectedCell={session.selectedCell}
            overrides={session.overrides}
            onSelectCell={handleSelectCell}
            onApplyMark={handleApplyMark}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onCancel={cancelEditMode}
          />
        ) : (
          summarySlot
        )}
      </div>

      {confirmOpen && (
        <ReportEditConfirmDialog
          diff={diff}
          markById={markById}
          saving={saving}
          error={saveError}
          conflicts={conflicts}
          onClose={() => {
            if (!saving) setConfirmOpen(false);
          }}
          onConfirm={() => void handleConfirmSave()}
          onReload={handleReloadAfterConflict}
        />
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
