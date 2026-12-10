"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Pencil } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { Toast, type ToastState } from "@/components/toast";
import { btn, Card, Empty, PageHeader } from "@/components/ui";
import type { Cycle } from "@/lib/cycles";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { guardUnsavedLeave } from "@/modules/attendance/leave-guard";
import type { RollCallTitle } from "@/modules/attendance/lists";
import type { Levels } from "@/modules/attendance/rate";
import type { ReportSection } from "@/modules/attendance/report";
import type { ReportMatrix as ReportMatrixData } from "@/modules/attendance/report-matrix";
import {
  applyCellMark,
  applyMatrixKeyIntent,
  buildBatchEditsPayload,
  buildEditDiff,
  computeLivePreview,
  createEditSession,
  discardEditSession,
  pendingEditCount,
  redoEdit,
  resolveDiscardAction,
  resolveGlobalEditKeyIntent,
  shouldGuardEditLeave,
  undoEdit,
  type DiscardIntent,
  type MatrixCellCoord,
  type MatrixEditSession,
  type MatrixKeyEventInput,
  type MatrixKeyOutcome,
} from "@/modules/attendance/report-matrix-edit";
import type { Period, ReportSort, ReportView } from "@/modules/attendance/report-period";
import type { BatchMarkConflict } from "@/modules/attendance/roll-calls";
import { saveReportMatrixEdits } from "./actions";
import { ReportEditConfirmDialog } from "./report-edit-confirm-dialog";
import { ReportExportMenu } from "./report-export-menu";
import { useReportFilters } from "./report-filters";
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
  /** Each Roll call column's rate before any edit. */
  rollCallRates: Readonly<Record<number, number | null>>;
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
  rollCallRates,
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
  const [discardIntent, setDiscardIntent] = useState<DiscardIntent | null>(null);
  const [bypassGuard, setBypassGuard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<BatchMarkConflict[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastIdRef = useRef(0);

  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setSession(createEditSession(matrix, sections, false));
    setConfirmOpen(false);
    setDiscardIntent(null);
    setBypassGuard(false);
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
  const livePreview = useMemo(
    () => (session.isEditing ? computeLivePreview(matrix, sections, session.overrides) : null),
    [matrix, sections, session.isEditing, session.overrides],
  );

  const shouldGuardLeave = shouldGuardEditLeave(matrix, session, bypassGuard);
  useEffect(() => {
    if (!shouldGuardLeave) return;
    return guardUnsavedLeave(window, document, (href) => setDiscardIntent({ kind: "navigate", href }));
  }, [shouldGuardLeave]);

  const resetToSession = useCallback((nextSession: MatrixEditSession, bypass = false) => {
    setConfirmOpen(false);
    setDiscardIntent(null);
    setBypassGuard(bypass);
    setSaveError(null);
    setConflicts([]);
    setSession(nextSession);
  }, []);

  const showToast = (tone: ToastState["tone"], text: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, tone, text });
  };

  const enterEditMode = () => {
    if (!canEditMatrix) return;
    resetToSession(createEditSession(matrix, sections, true));
  };

  const requestDiscard = useCallback(
    (intent: DiscardIntent): boolean => {
      const decision = resolveDiscardAction(matrix, session, intent);
      if (decision.action === "confirm") {
        setDiscardIntent(decision.intent);
        return false;
      }
      resetToSession(decision.nextSession);
      return true;
    },
    [matrix, resetToSession, session],
  );

  const requestCancel = useCallback(() => {
    if (confirmOpen || discardIntent !== null || saving) return;
    if (document.querySelector("dialog[open]")) return;
    requestDiscard({ kind: "exit" });
  }, [confirmOpen, discardIntent, requestDiscard, saving]);

  const handleConfirmDiscard = () => {
    const intent = discardIntent;
    resetToSession(discardEditSession(), intent?.kind === "navigate");
    if (intent?.kind === "navigate") {
      router.push(intent.href);
    }
  };

  const handleBeforeFilterNavigate = (href: string): boolean => {
    if (!session.isEditing) return true;
    return requestDiscard({ kind: "navigate", href });
  };

  useEffect(() => {
    if (!session.isEditing || confirmOpen || discardIntent !== null || saving) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (document.querySelector("dialog[open]")) return;
      const target = e.target;
      if (target instanceof HTMLElement && target.closest("dialog, [role='dialog']")) return;

      const intent = resolveGlobalEditKeyIntent({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        isComposing: e.isComposing,
      });
      if (!intent) return;

      if (intent === "cancel") {
        e.preventDefault();
        requestCancel();
        return;
      }

      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.matches("input, textarea, select"))
      ) {
        return;
      }

      e.preventDefault();
      setSession((prev) => (intent === "undo" ? undoEdit(matrix, prev) : redoEdit(matrix, prev)));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmOpen, discardIntent, matrix, requestCancel, saving, session.isEditing]);

  const handleCellKey = (input: MatrixKeyEventInput): MatrixKeyOutcome => {
    if (confirmOpen || discardIntent !== null || saving) {
      return { session, intent: { type: "passthrough" } };
    }
    const outcome = applyMatrixKeyIntent(matrix, sections, session, input);
    if (outcome.intent.type === "cancel") {
      requestCancel();
    } else if (outcome.session !== session) {
      setSession(outcome.session);
    }
    return outcome;
  };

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
        resetToSession(discardEditSession());
        showToast("ok", t("attendance.report.savedToast", { count: res.updatedCount }));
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
    resetToSession(discardEditSession());
    router.refresh();
  };

  const { button: filtersButton, pills: filterPills } = useReportFilters({
    period: filters.period,
    nowIso,
    titleId: filters.titleId,
    groupId: filters.groupId,
    sort: filters.sort,
    view,
    cycles,
    titles,
    groups,
    onBeforeNavigate: handleBeforeFilterNavigate,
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
                  <button type="button" disabled={saving} onClick={() => requestDiscard({ kind: "exit" })} className={btn.ghost}>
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
            matrix={matrix}
            sections={livePreview ? livePreview.sections : sections}
            headed={headed}
            levels={levels}
            overallAverage={livePreview ? livePreview.overallAverage : overallAverage}
            rollCallRates={livePreview ? livePreview.rollCallRates : rollCallRates}
            period={filters.period}
            titleId={filters.titleId}
            isEditing={session.isEditing}
            selectedCell={session.selectedCell}
            overrides={session.overrides}
            onSelectCell={handleSelectCell}
            onApplyMark={handleApplyMark}
            onCellKey={handleCellKey}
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

      {discardIntent !== null && (
        <Dialog title={t("attendance.report.discardTitle")} onClose={() => setDiscardIntent(null)}>
          <p className="text-sm text-mute">{t("attendance.report.discardBody", { count: pendingCount })}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={handleConfirmDiscard} className={btn.danger}>
              {t("attendance.report.discardChanges")}
            </button>
            <button type="button" data-autofocus onClick={() => setDiscardIntent(null)} className={btn.primary}>
              {t("attendance.report.keepEditing")}
            </button>
          </div>
        </Dialog>
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
