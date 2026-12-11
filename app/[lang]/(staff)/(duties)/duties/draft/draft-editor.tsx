"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import {
  Eye,
  LayoutList,
  LoaderCircle,
  Save,
  Scale,
  Send,
  Settings,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { Toast, type ToastState } from "@/components/toast";
import { Badge, Card, Notice, btn, input, label } from "@/components/ui";
import { BREAKPOINT, useMediaQuery } from "@/lib/device";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import { stepRowIndex } from "@/modules/duties/picker-keys";
import {
  DUTY_PLAN_TITLE_MAX,
  type DutyAssignment,
  type DutyPlanMeta,
  type DutyPlanStudent,
  type PublishedRound,
} from "@/modules/duties/plans-model";
import {
  cellMatchesHighlight,
  type RoundMatrixCell,
  type RoundMatrixRow,
  type RoundSource,
} from "@/modules/duties/workspace-model";
import {
  discardDraft,
  fairAssignDraftUnassignedAction,
  publishDraft,
  saveDraftTitle,
} from "../actions";
import { CoveragePanel } from "../coverage-panel";
import { CurrentRoundView } from "../current-round-view";
import { DutiesDrawer } from "../duties-drawer";
import { DutiesToolbar } from "../duties-toolbar";
import { FairnessDrawer, PinnedFairnessAside } from "../fairness-drawer";
import { HighlightBanner } from "../highlight-banner";
import { RoundMatrix } from "../round-matrix";
import { useDutiesWorkspace } from "../use-duties-workspace";
import { DraftCellPicker } from "./draft-cell-picker";
import { usePendingDraftEdits } from "./use-pending-draft-edits";

/**
 * Matrix-first shared draft Duty plan editor (`/duties/draft`, Spec #147, Ticket #152):
 * - Round Matrix with recent published rounds left-to-right and the editable shared Draft as the
 *   rightmost column, using shared toolbar filters (Group/Club, search, Unassigned only against
 *   the draft, Show inactive).
 * - Inline Draft cell picker popover (swipe-to-close bottom sheet on mobile) with search, keyboard
 *   navigation down rows, `[Code] Full Name`, live draft count, live Student fairness badge, 1-click
 *   atomic assign/replace, multi-duty toggle, and one-click `Clear (-)`.
 * - Permanently visible compact Coverage (`Verteilung`) sidebar on desktop (drawer on mobile) that
 *   updates live on every edit and cross-highlights matching cells across the Round Matrix.
 * - On-demand Fairness Tally drawer (live-including draft edits, pinnable side-by-side on wide
 *   screens) and Current Round preview drawer (By Student / By Duty, Print, Copy as text).
 * - Preserves inactive-Student blocking banner, optional title editor, Discard confirmation, and
 *   Publish confirmation summary.
 */
export function DraftEditor({
  draft,
  draftAssignments,
  rounds,
  dutyTypes,
  students,
  groups,
}: {
  draft: DutyPlanMeta;
  draftAssignments: readonly DutyAssignment[];
  rounds: readonly PublishedRound[];
  /** Full Duty type catalog (active + retired); active-only filtering happens in the projection. */
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  groups: readonly { id: number; publicId: string; name: string; kind: GroupKind; color: string | null }[];
}) {
  const { t, f } = useI18n();
  const isDesktop = useMediaQuery(BREAKPOINT.lg);
  const isUltraWide = useMediaQuery("(width >= 96rem)");

  const [coverageDrawerOpen, setCoverageDrawerOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Draft cell picker & confirmation dialogs.
  const [pickerStudentId, setPickerStudentId] = useState<number | null>(null);
  const [pickerAnchorEl, setPickerAnchorEl] = useState<HTMLElement | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  // Toasts and the save error message.
  const [mutationError, setMutationError] = useState<Message | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [fairAssignPending, startFairAssignTransition] = useTransition();

  const toastIdRef = useRef(0);
  const cellButtonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const pushToast = useCallback(
    (tone: ToastState["tone"], msg: Message) => {
      toastIdRef.current += 1;
      setToast({ id: toastIdRef.current, tone, text: t.message(msg) });
    },
    [t],
  );

  const pushErrorToast = useCallback(
    (msg: Message) => pushToast("error", msg),
    [pushToast],
  );

  const reportSaveError = useCallback(
    (msg: Message) => {
      setMutationError(msg);
      pushErrorToast(msg);
    },
    [pushErrorToast],
  );

  // Optimistic per-Student draft edits, shown before the server confirms them.
  const pendingEdits = usePendingDraftEdits({
    draftId: draft.id,
    serverAssignments: draftAssignments,
    onError: reportSaveError,
  });
  const effectiveDraftAssignments = pendingEdits.effectiveAssignments;

  const draftColumn = useMemo(
    () => ({ plan: draft, assignments: effectiveDraftAssignments }),
    [draft, effectiveDraftAssignments],
  );

  const ws = useDutiesWorkspace({
    rounds,
    draft: draftColumn,
    dutyTypes,
    students,
    groupBy: groups,
  });

  const fullName = ws.localeBundle.formatFullName;
  const publishSummary = ws.publishSummary!;
  const hasActiveDutyTypes = ws.coverage.totalDutyTypes > 0;
  const unassignedActiveCount = publishSummary.unassignedActiveStudentCount;

  const draftRoundSource = useMemo<RoundSource>(
    () => ({
      kind: "draft",
      plan: draft,
      roundNumber: null,
      assignments: effectiveDraftAssignments,
    }),
    [draft, effectiveDraftAssignments],
  );

  const draftDutyIdsByStudent = useMemo(() => {
    const map = new Map<number, number[]>();
    for (const a of effectiveDraftAssignments) {
      const list = map.get(a.studentId);
      if (list) list.push(a.dutyTypeId);
      else map.set(a.studentId, [a.dutyTypeId]);
    }
    return map;
  }, [effectiveDraftAssignments]);

  const activePickerRowIndex = useMemo(
    () =>
      pickerStudentId === null
        ? -1
        : ws.matrix.rows.findIndex((r) => r.student.id === pickerStudentId),
    [ws.matrix.rows, pickerStudentId],
  );

  const activePickerRow =
    activePickerRowIndex >= 0 ? ws.matrix.rows[activePickerRowIndex] : null;

  const commitPendingEdit = pendingEdits.commit;
  const commitStudentDuties = useCallback(
    (studentId: number, dutyTypeIds: readonly number[]) => {
      if (commitPendingEdit(studentId, dutyTypeIds)) setMutationError(null);
    },
    [commitPendingEdit],
  );

  const focusCellButton = useCallback((studentId: number) => {
    window.requestAnimationFrame(() => {
      cellButtonRefs.current.get(studentId)?.focus();
    });
  }, []);

  const openPickerFor = useCallback((studentId: number, explicitEl?: HTMLElement | null) => {
    const el = explicitEl ?? cellButtonRefs.current.get(studentId) ?? null;
    el?.scrollIntoView({ block: "nearest" });
    setPickerStudentId(studentId);
    setPickerAnchorEl(el);
  }, []);

  const handleClosePicker = useCallback(
    (restoreFocus = false) => {
      const closingId = pickerStudentId;
      setPickerStudentId(null);
      setPickerAnchorEl(null);
      if (restoreFocus && closingId !== null) {
        focusCellButton(closingId);
      }
    },
    [pickerStudentId, focusCellButton],
  );

  const handleStepRow = useCallback(
    (delta: 1 | -1) => {
      if (activePickerRowIndex < 0) {
        setPickerStudentId(null);
        setPickerAnchorEl(null);
        return;
      }
      const nextIdx = stepRowIndex(activePickerRowIndex, ws.matrix.rows.length, delta);
      if (nextIdx === null) {
        handleClosePicker(true);
        return;
      }
      openPickerFor(ws.matrix.rows[nextIdx].student.id);
    },
    [activePickerRowIndex, ws.matrix.rows, handleClosePicker, openPickerFor],
  );

  const handlePickerSave = useCallback(
    (
      dutyTypeIds: readonly number[],
      options: { advanceRow?: 1 | -1; close?: boolean },
    ) => {
      if (!activePickerRow) return;
      const studentId = activePickerRow.student.id;

      // Resolve the next visible Student BEFORE committing, so advancing works smoothly even when
      // the "Unassigned only" filter immediately hides the just-assigned row.
      let nextStudentId: number | null = null;
      if (options.advanceRow) {
        const nextIdx = stepRowIndex(
          activePickerRowIndex,
          ws.matrix.rows.length,
          options.advanceRow,
        );
        nextStudentId = nextIdx !== null ? ws.matrix.rows[nextIdx].student.id : null;
      }

      commitStudentDuties(studentId, dutyTypeIds);

      if (options.advanceRow) {
        if (nextStudentId !== null) {
          openPickerFor(nextStudentId);
        } else {
          handleClosePicker(true);
        }
      } else if (options.close) {
        handleClosePicker(true);
      }
    },
    [
      activePickerRow,
      activePickerRowIndex,
      ws.matrix.rows,
      commitStudentDuties,
      handleClosePicker,
      openPickerFor,
    ],
  );

  const handleRemoveInactiveStudent = (studentId: number) => {
    commitStudentDuties(studentId, []);
  };

  const handleFairAssignUnassigned = () => {
    if (
      unassignedActiveCount === 0 ||
      !hasActiveDutyTypes ||
      fairAssignPending ||
      pendingEdits.hasPendingEdits
    ) {
      return;
    }
    handleClosePicker(false);
    setMutationError(null);
    startFairAssignTransition(async () => {
      const res = await fairAssignDraftUnassignedAction(draft.id, ws.fairnessWindow);
      if (res?.error) {
        setMutationError(res.error);
        pushErrorToast(res.error);
      } else if (res?.notice) {
        pushToast("ok", res.notice);
      }
    });
  };

  const handleToggleFairness = () => {
    ws.setFairnessOpen((open) => {
      if (!open) {
        setCoverageDrawerOpen(false);
        setPreviewOpen(false);
      }
      return !open;
    });
  };

  const handleOpenPreview = () => {
    setCoverageDrawerOpen(false);
    if (!ws.isFairnessPinned) ws.setFairnessOpen(false);
    setPreviewOpen(true);
  };

  const handleOpenCoverageDrawer = () => {
    setPreviewOpen(false);
    if (!ws.isFairnessPinned) ws.setFairnessOpen(false);
    setCoverageDrawerOpen(true);
  };

  const renderDraftCell = (row: RoundMatrixRow, cell: RoundMatrixCell, rowIndex: number) => {
    const studentId = row.student.id;
    const isOpen = pickerStudentId === studentId;
    const isSaving = pendingEdits.isSaving(studentId);
    const isMatched = cellMatchesHighlight(cell, ws.highlightedDutyTypeId);
    const isDimmed = ws.highlightedDutyTypeId !== null && !isMatched;
    const studentName = fullName(row.student);
    const dutiesSummary = cell.isEmpty
      ? t("duties.matrix.unassignedCell")
      : cell.duties.map((d) => `${d.code} (${d.name})`).join(", ");

    return (
      <button
        ref={(el) => {
          if (el) cellButtonRefs.current.set(studentId, el);
          else cellButtonRefs.current.delete(studentId);
        }}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={t("duties.draft.editCellLabel", {
          student: studentName,
          duties: dutiesSummary,
        })}
        title={dutiesSummary}
        onClick={(e) => {
          if (isOpen) handleClosePicker(false);
          else openPickerFor(studentId, e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const nextIdx = stepRowIndex(
              rowIndex,
              ws.matrix.rows.length,
              e.key === "ArrowDown" ? 1 : -1,
            );
            if (nextIdx !== null) {
              const nextId = ws.matrix.rows[nextIdx].student.id;
              cellButtonRefs.current.get(nextId)?.focus();
            }
          }
        }}
        className={`inline-flex min-h-8 w-full min-w-[4.5rem] cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs leading-tight whitespace-nowrap transition-all ${
          isOpen
            ? "bg-pine-soft font-bold text-pine shadow-[var(--shadow-lift)]"
            : isMatched
              ? "bg-pine-soft font-bold text-pine"
              : row.isFlaggedInactive
                ? "bg-danger-soft/70 font-semibold text-danger hover:bg-danger-soft"
                : cell.isEmpty
                  ? "text-faint hover:bg-surface hover:text-ink hover:shadow-[var(--shadow-card)]"
                  : "bg-surface/85 font-bold text-ink-strong shadow-[var(--shadow-card)] hover:bg-surface hover:shadow-[var(--shadow-lift)]"
        } ${isDimmed && !isOpen ? "opacity-40" : ""}`}
      >
        {isSaving ? (
          <LoaderCircle className="size-3.5 shrink-0 motion-safe:animate-spin text-pine" aria-hidden />
        ) : null}
        <span>{cell.displayText}</span>
      </button>
    );
  };

  // On desktop (`lg+`), Coverage stays permanently visible:
  // - Normal desktop (`lg+`, Fairness not pinned): right sidebar beside the Round Matrix.
  // - Wide desktop (`2xl+`, Fairness pinned): 3-column layout (Matrix | Coverage | Fairness).
  // - Standard `xl` with Fairness pinned (1280px–1535px): compact Coverage card above the Matrix
  //   so neither the Matrix nor the pinned Fairness heatmap gets squeezed horizontally.
  const showSidebarCoverage = isDesktop && (!ws.isFairnessPinned || isUltraWide);
  const showInlineStripCoverage = isDesktop && ws.isFairnessPinned && !isUltraWide;

  return (
    <div className="flex flex-col gap-4">
      {/* Blocking banner when any Student in the draft has become inactive */}
      {!publishSummary.canPublish && (
        <section
          role="alert"
          className="rounded-[var(--radius-room)] bg-danger-soft p-4 print:hidden"
        >
          <p className="text-sm font-bold text-danger">{t("duties.draft.inactiveBannerTitle")}</p>
          <p className="mt-1 text-xs text-danger">{t("duties.draft.inactiveBannerNote")}</p>
          <ul className="mt-3 flex flex-col gap-2">
            {publishSummary.inactiveStudents.map(({ student, dutyTypes: studentDuties }) => {
              const busy = pendingEdits.isSaving(student.id);
              return (
                <li
                  key={student.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-sm shadow-[var(--shadow-card)]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{fullName(student)}</span>
                    <Badge tone="danger">{t("duties.badges.inactive")}</Badge>
                    {studentDuties.map((dutyType) => (
                      <span
                        key={dutyType.id}
                        className="inline-flex items-center gap-1 text-xs text-mute"
                      >
                        <span>·</span>
                        <span className="rounded-full bg-sunken px-1.5 py-0.5 font-bold text-ink-strong">
                          {dutyType.code}
                        </span>
                        <span>{dutyType.name}</span>
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemoveInactiveStudent(student.id)}
                    className={btn.danger}
                  >
                    {busy ? (
                      <LoaderCircle className="motion-safe:animate-spin" aria-hidden />
                    ) : (
                      <X aria-hidden />
                    )}
                    {t("duties.draft.remove")}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Title editor + Discard / Publish bar */}
      <Card className="print:hidden">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <ActionForm
              key={draft.title ?? ""}
              action={saveDraftTitle}
              className="flex min-w-0 flex-1 flex-wrap items-end gap-2"
            >
              <input type="hidden" name="draftId" value={draft.id} />
              <label className={`${label} min-w-0 flex-1 sm:max-w-sm`}>
                {t("duties.draft.planTitle")}
                <input
                  name="title"
                  maxLength={DUTY_PLAN_TITLE_MAX}
                  defaultValue={draft.title ?? ""}
                  placeholder={t("duties.draft.planTitlePlaceholder")}
                  className={input}
                />
              </label>
              <SubmitButton variant="secondary">
                <Save aria-hidden />
                {t("common.save")}
              </SubmitButton>
            </ActionForm>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDiscardOpen(true)}
                className={btn.danger}
              >
                <Trash2 aria-hidden />
                {t("duties.draft.discard")}
              </button>
              <button
                type="button"
                disabled={!publishSummary.canPublish}
                onClick={() => setPublishOpen(true)}
                className={btn.primary}
              >
                <Send aria-hidden />
                {t("duties.draft.publish")}
              </button>
            </div>
          </div>

          <p className="text-xs text-mute">
            {t("duties.draft.sharedHint")} {t("duties.draft.titleFallbackHint")}
          </p>
        </div>
      </Card>

      {!hasActiveDutyTypes && (
        <Card className="print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-mute">{t("duties.active.noTypesHint")}</p>
            <Link href="/settings/duties#types" className={btn.secondary}>
              <Settings aria-hidden />
              {t("duties.active.openSettings")}
            </Link>
          </div>
        </Card>
      )}

      {mutationError && (
        <div className="print:hidden">
          <Notice tone="danger">{t.message(mutationError)}</Notice>
        </div>
      )}

      {/* Shared toolbar filters + on-demand drawer triggers */}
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
        actions={
          <>
            {/* Mobile/tablet on-demand Coverage drawer trigger (desktop has permanent sidebar) */}
            {!isDesktop && (
              <button
                type="button"
                onClick={handleOpenCoverageDrawer}
                aria-expanded={coverageDrawerOpen}
                className={btn.secondary}
              >
                <LayoutList aria-hidden />
                <span>{t("duties.coverage.openButton")}</span>
                {ws.coverage.unassignedCount > 0 && (
                  <Badge tone="warn">{f.number(ws.coverage.unassignedCount)}</Badge>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleFairAssignUnassigned}
              disabled={
                unassignedActiveCount === 0 ||
                !hasActiveDutyTypes ||
                fairAssignPending ||
                pendingEdits.hasPendingEdits
              }
              title={t("duties.draft.fairAssignTitle")}
              className={btn.secondary}
            >
              {fairAssignPending ? (
                <LoaderCircle className="motion-safe:animate-spin" aria-hidden />
              ) : (
                <Sparkles aria-hidden />
              )}
              <span>{t("duties.draft.fairAssignButton")}</span>
              {unassignedActiveCount > 0 && (
                <Badge>{f.number(unassignedActiveCount)}</Badge>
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

            <button
              type="button"
              onClick={handleOpenPreview}
              aria-expanded={previewOpen}
              className={btn.secondary}
            >
              <Eye aria-hidden />
              <span>{t("duties.draft.previewButton")}</span>
            </button>
          </>
        }
      />

      {ws.highlightedDuty && (
        <HighlightBanner duty={ws.highlightedDuty} onClear={ws.clearHighlight} />
      )}

      {/* Main workspace: Round Matrix + permanent desktop Coverage (+ optional pinned Fairness) */}
      <div
        className={
          ws.isFairnessPinned
            ? isUltraWide
              ? "grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_16.5rem_minmax(22rem,28rem)] 2xl:items-start print:block"
              : "grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,30rem)] xl:items-start print:block"
            : "grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_17.5rem] lg:items-start print:block"
        }
      >
        <div className="flex min-w-0 flex-col gap-4">
          {showInlineStripCoverage && (
            <Card className="print:hidden">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink-strong">
                  {t("duties.coverage.title")}
                </h2>
              </div>
              <CoveragePanel
                coverage={ws.coverage}
                highlightedDutyTypeId={ws.highlightedDutyTypeId}
                onToggleHighlight={ws.toggleHighlight}
                onClearHighlight={ws.clearHighlight}
                compact
              />
            </Card>
          )}

          <RoundMatrix
            matrix={ws.matrix}
            highlightedDutyTypeId={ws.highlightedDutyTypeId}
            window={ws.roundWindow}
            onWindowChange={ws.setRoundWindow}
            renderDraftCell={renderDraftCell}
          />
        </div>

        {/* Permanently visible desktop Coverage (Verteilung) sidebar */}
        {showSidebarCoverage && (
          <aside
            aria-label={t("duties.coverage.title")}
            className="flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)] lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] print:hidden"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="text-sm font-bold text-ink-strong">{t("duties.coverage.title")}</h2>
              {ws.coverage.unassignedCount > 0 && (
                <Badge tone="warn">{f.number(ws.coverage.unassignedCount)}</Badge>
              )}
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
              <CoveragePanel
                coverage={ws.coverage}
                highlightedDutyTypeId={ws.highlightedDutyTypeId}
                onToggleHighlight={ws.toggleHighlight}
                onClearHighlight={ws.clearHighlight}
                compact
              />
            </div>
          </aside>
        )}

        {/* Pinned live Fairness Tally sidebar on wide screens (xl+) */}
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

      {/* Inline Draft cell picker (desktop popover / mobile bottom sheet) */}
      {activePickerRow && (
        <DraftCellPicker
          key={activePickerRow.student.id}
          student={activePickerRow.student}
          currentDutyIds={draftDutyIdsByStudent.get(activePickerRow.student.id) ?? []}
          dutyTypes={dutyTypes}
          coverage={ws.coverage}
          fairnessMap={ws.fairnessMap}
          anchorEl={pickerAnchorEl}
          onSave={handlePickerSave}
          onStepRow={handleStepRow}
          onClose={handleClosePicker}
        />
      )}

      {/* Mobile Coverage drawer */}
      {coverageDrawerOpen && !isDesktop && (
        <DutiesDrawer
          title={t("duties.coverage.title")}
          onClose={() => setCoverageDrawerOpen(false)}
        >
          <CoveragePanel
            coverage={ws.coverage}
            highlightedDutyTypeId={ws.highlightedDutyTypeId}
            onToggleHighlight={ws.toggleHighlight}
            onClearHighlight={ws.clearHighlight}
          />
        </DutiesDrawer>
      )}

      {/* On-demand live Fairness Tally drawer */}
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

      {/* On-demand Current Round preview drawer (By Student / By Duty, Print, Copy as text) */}
      {previewOpen && (
        <DutiesDrawer
          title={t("duties.draft.previewTitle")}
          maxWidthClassName="sm:max-w-2xl lg:max-w-3xl"
          onClose={() => setPreviewOpen(false)}
        >
          <CurrentRoundView
            round={draftRoundSource}
            dutyTypes={dutyTypes}
            students={students}
            groups={groups}
            filter={ws.filter}
            compact
          />
        </DutiesDrawer>
      )}

      {/* Publish confirmation Dialog */}
      {publishOpen && (
        <Dialog
          title={t("duties.draft.publishTitle")}
          onClose={() => setPublishOpen(false)}
          swipeToClose
        >
          <div className="flex flex-col gap-3 text-sm text-ink">
            {publishSummary.changedStudentCount === 0 ? (
              <p>{t("duties.draft.publishNoChanges")}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {publishSummary.updatedStudentCount > 0 && (
                  <li>
                    {t("duties.draft.publishUpdatedCount", {
                      count: publishSummary.updatedStudentCount,
                    })}
                  </li>
                )}
                {publishSummary.clearedStudentCount > 0 && (
                  <li>
                    {t("duties.draft.publishClearedCount", {
                      count: publishSummary.clearedStudentCount,
                    })}
                  </li>
                )}
              </ul>
            )}

            {publishSummary.unassignedDutyTypes.length > 0 && (
              <Notice tone="amber">
                {t("duties.draft.publishUnassignedWarning", {
                  count: publishSummary.unassignedDutyTypes.length,
                  names: publishSummary.unassignedDutyTypes
                    .map((d) => `[${d.code}] ${d.name}`)
                    .join(", "),
                })}
              </Notice>
            )}

            <p className="text-xs text-mute">{t("duties.draft.publishArchiveNote")}</p>
          </div>

          <ActionForm action={publishDraft} className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setPublishOpen(false)}
              className={btn.secondary}
            >
              {t("common.cancel")}
            </button>
            <SubmitButton disabled={!publishSummary.canPublish}>
              <Send aria-hidden />
              {t("duties.draft.publishConfirm")}
            </SubmitButton>
          </ActionForm>
        </Dialog>
      )}

      {/* Discard confirmation Dialog */}
      {discardOpen && (
        <Dialog
          title={t("duties.draft.discardTitle")}
          onClose={() => setDiscardOpen(false)}
          swipeToClose
        >
          <p className="text-sm text-ink">{t("duties.draft.discardConfirm")}</p>
          <ActionForm action={discardDraft} className="flex flex-wrap justify-end gap-2">
            <input type="hidden" name="draftId" value={draft.id} />
            <button
              type="button"
              onClick={() => setDiscardOpen(false)}
              className={btn.secondary}
            >
              {t("common.cancel")}
            </button>
            <SubmitButton variant="danger">
              <Trash2 aria-hidden />
              {t("duties.draft.discard")}
            </SubmitButton>
          </ActionForm>
        </Dialog>
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
