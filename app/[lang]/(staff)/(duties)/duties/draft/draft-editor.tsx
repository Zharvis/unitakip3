"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import {
  Eye,
  LayoutList,
  LoaderCircle,
  Pin,
  PinOff,
  Save,
  Scale,
  Send,
  Settings,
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
import type { CurrentRoundSource } from "@/modules/duties/current-round-model";
import {
  applyStudentDraftDuties,
  stepRowIndex,
} from "@/modules/duties/draft-picker-model";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import {
  DEFAULT_FAIRNESS_WINDOW,
  buildFairnessTally,
  buildStudentFairnessMap,
  type FairnessSort,
  type FairnessWindow,
} from "@/modules/duties/fairness-model";
import {
  DUTY_PLAN_TITLE_MAX,
  summarizeDraftPublish,
  type DutyAssignment,
  type DutyPlanMeta,
  type DutyPlanStudent,
} from "@/modules/duties/plans-model";
import {
  buildCoverage,
  buildRoundMatrix,
  cellMatchesHighlight,
  toggleHighlightedDutyType,
  type PublishedRound,
  type RoundMatrixCell,
  type RoundMatrixRow,
  type RoundWindow,
} from "@/modules/duties/spreadsheet-model";
import {
  discardDraft,
  publishDraft,
  saveDraftTitle,
  setDraftStudentDutiesAction,
} from "../actions";
import { CoveragePanel } from "../coverage-panel";
import { CurrentRoundView } from "../current-round-view";
import { DutiesDrawer } from "../duties-drawer";
import { DutiesToolbar } from "../duties-toolbar";
import { FairnessPanel } from "../fairness-panel";
import { RoundMatrix } from "../round-matrix";
import { DraftCellPicker } from "./draft-cell-picker";

type PendingOverride = {
  dutyTypeIds: readonly number[];
  seq: number;
};

function sameDutySet(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((id) => setA.has(id));
}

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
  allDutyTypes,
  students,
  groups,
}: {
  draft: DutyPlanMeta;
  draftAssignments: readonly DutyAssignment[];
  rounds: readonly PublishedRound[];
  /** Active (non-retired) Duty types in canonical display order. */
  dutyTypes: readonly DutyType[];
  /** All Duty types (active + retired) for historical matrix cells & Current Round preview. */
  allDutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  groups: readonly { id: number; name: string; kind: GroupKind }[];
}) {
  const { locale, settings, t, f } = useI18n();
  const isDesktop = useMediaQuery(BREAKPOINT.lg);
  const isWideDesktop = useMediaQuery(BREAKPOINT.xl);
  const isUltraWide = useMediaQuery("(width >= 96rem)");

  // Shared toolbar filters.
  const [groupId, setGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);

  // Matrix & panels state.
  const [roundWindow, setRoundWindow] = useState<RoundWindow>("recent");
  const [highlightedDutyTypeId, setHighlightedDutyTypeId] = useState<number | null>(null);
  const [coverageDrawerOpen, setCoverageDrawerOpen] = useState(false);
  const [fairnessOpen, setFairnessOpen] = useState(false);
  const [fairnessPinned, setFairnessPinned] = useState(false);
  const [fairnessWindow, setFairnessWindow] = useState<FairnessWindow>(DEFAULT_FAIRNESS_WINDOW);
  const [fairnessSort, setFairnessSort] = useState<FairnessSort>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Draft cell picker & confirmation dialogs.
  const [pickerStudentId, setPickerStudentId] = useState<number | null>(null);
  const [pickerAnchorEl, setPickerAnchorEl] = useState<HTMLElement | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  // Optimistic per-student draft overrides & error reporting.
  const [pendingOverrides, setPendingOverrides] = useState<Map<number, PendingOverride>>(
    () => new Map(),
  );
  const [mutationError, setMutationError] = useState<Message | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [, startTransition] = useTransition();

  const saveSeqRef = useRef(0);
  const toastIdRef = useRef(0);
  const cellButtonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const isFairnessPinned = fairnessOpen && fairnessPinned && isWideDesktop;

  const effectiveDraftAssignments = useMemo(() => {
    if (pendingOverrides.size === 0) return draftAssignments;
    let next: readonly DutyAssignment[] = draftAssignments;
    for (const [studentId, override] of pendingOverrides) {
      next = applyStudentDraftDuties(next, studentId, override.dutyTypeIds);
    }
    return next;
  }, [draftAssignments, pendingOverrides]);

  const activeRound = useMemo(
    () => rounds.find((r) => r.plan.status === "active") ?? null,
    [rounds],
  );

  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const filter = useMemo(
    () => ({ groupId, search, unassignedOnly, showInactive }),
    [groupId, search, unassignedOnly, showInactive],
  );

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

  const draftColumn = useMemo(
    () => ({ plan: draft, assignments: effectiveDraftAssignments }),
    [draft, effectiveDraftAssignments],
  );

  const matrix = useMemo(
    () =>
      buildRoundMatrix({
        rounds,
        draft: draftColumn,
        dutyTypes: allDutyTypes,
        students,
        filter,
        window: roundWindow,
        compareNames,
        formatFullName: fullName,
        formatDate: f.date,
        dateFormat: settings.dateFormat,
        locale,
      }),
    [
      rounds,
      draftColumn,
      allDutyTypes,
      students,
      filter,
      roundWindow,
      compareNames,
      fullName,
      f.date,
      settings.dateFormat,
      locale,
    ],
  );

  const coverage = useMemo(
    () => buildCoverage(dutyTypes, effectiveDraftAssignments, studentsById),
    [dutyTypes, effectiveDraftAssignments, studentsById],
  );

  const fairnessTally = useMemo(
    () =>
      buildFairnessTally({
        rounds,
        draft: draftColumn,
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
      draftColumn,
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

  const fairnessMap = useMemo(
    () =>
      buildStudentFairnessMap({
        rounds,
        draft: draftColumn,
        dutyTypes,
        window: fairnessWindow,
      }),
    [rounds, draftColumn, dutyTypes, fairnessWindow],
  );

  const publishSummary = useMemo(
    () =>
      summarizeDraftPublish({
        dutyTypes,
        activeAssignments: activeRound?.assignments ?? [],
        draftAssignments: effectiveDraftAssignments,
        studentsById,
      }),
    [dutyTypes, activeRound, effectiveDraftAssignments, studentsById],
  );

  const draftRoundSource = useMemo<CurrentRoundSource>(
    () => ({
      kind: "draft",
      plan: draft,
      roundNumber: null,
      assignments: effectiveDraftAssignments,
    }),
    [draft, effectiveDraftAssignments],
  );

  const highlightedDuty = useMemo(
    () =>
      highlightedDutyTypeId === null
        ? null
        : (dutyTypes.find((d) => d.id === highlightedDutyTypeId) ?? null),
    [dutyTypes, highlightedDutyTypeId],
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
        : matrix.rows.findIndex((r) => r.student.id === pickerStudentId),
    [matrix.rows, pickerStudentId],
  );

  const activePickerRow =
    activePickerRowIndex >= 0 ? matrix.rows[activePickerRowIndex] : null;

  const pushErrorToast = useCallback(
    (msg: Message) => {
      toastIdRef.current += 1;
      setToast({ id: toastIdRef.current, tone: "error", text: t.message(msg) });
    },
    [t],
  );

  const commitStudentDuties = useCallback(
    (studentId: number, dutyTypeIds: readonly number[]) => {
      const current = draftDutyIdsByStudent.get(studentId) ?? [];
      if (sameDutySet(current, dutyTypeIds)) return;

      const seq = ++saveSeqRef.current;
      setMutationError(null);
      setPendingOverrides((prev) => {
        const next = new Map(prev);
        next.set(studentId, { dutyTypeIds, seq });
        return next;
      });

      startTransition(async () => {
        const res = await setDraftStudentDutiesAction(draft.id, studentId, dutyTypeIds);
        setPendingOverrides((prev) => {
          const cur = prev.get(studentId);
          if (!cur || cur.seq !== seq) return prev;
          const next = new Map(prev);
          next.delete(studentId);
          return next;
        });
        if (res?.error) {
          setMutationError(res.error);
          pushErrorToast(res.error);
        }
      });
    },
    [draft.id, draftDutyIdsByStudent, pushErrorToast],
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
      const nextIdx = stepRowIndex(activePickerRowIndex, matrix.rows.length, delta);
      if (nextIdx === null) {
        handleClosePicker(true);
        return;
      }
      openPickerFor(matrix.rows[nextIdx].student.id);
    },
    [activePickerRowIndex, matrix.rows, handleClosePicker, openPickerFor],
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
        const nextIdx = stepRowIndex(activePickerRowIndex, matrix.rows.length, options.advanceRow);
        nextStudentId = nextIdx !== null ? matrix.rows[nextIdx].student.id : null;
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
      matrix.rows,
      commitStudentDuties,
      handleClosePicker,
      openPickerFor,
    ],
  );

  const handleRemoveInactiveAssignment = (dutyTypeId: number, studentId: number) => {
    const current = draftDutyIdsByStudent.get(studentId) ?? [];
    const remaining = current.filter((id) => id !== dutyTypeId);
    commitStudentDuties(studentId, remaining);
  };

  const handleToggleHighlight = (dutyTypeId: number) => {
    setHighlightedDutyTypeId((current) => toggleHighlightedDutyType(current, dutyTypeId));
  };

  const handleToggleFairness = () => {
    setFairnessOpen((open) => {
      if (!open) {
        setCoverageDrawerOpen(false);
        setPreviewOpen(false);
      }
      return !open;
    });
  };

  const handleOpenPreview = () => {
    setCoverageDrawerOpen(false);
    if (!isFairnessPinned) setFairnessOpen(false);
    setPreviewOpen(true);
  };

  const handleOpenCoverageDrawer = () => {
    setPreviewOpen(false);
    if (!isFairnessPinned) setFairnessOpen(false);
    setCoverageDrawerOpen(true);
  };

  const renderDraftCell = (row: RoundMatrixRow, cell: RoundMatrixCell, rowIndex: number) => {
    const studentId = row.student.id;
    const isOpen = pickerStudentId === studentId;
    const isSaving = pendingOverrides.has(studentId);
    const isMatched = cellMatchesHighlight(cell, highlightedDutyTypeId);
    const isDimmed = highlightedDutyTypeId !== null && !isMatched;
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
              matrix.rows.length,
              e.key === "ArrowDown" ? 1 : -1,
            );
            if (nextIdx !== null) {
              const nextId = matrix.rows[nextIdx].student.id;
              cellButtonRefs.current.get(nextId)?.focus();
            }
          }
        }}
        className={`inline-flex min-h-8 w-full min-w-[4.5rem] cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs leading-tight whitespace-nowrap transition-all ${
          isOpen
            ? "bg-pine-soft font-bold text-pine ring-2 ring-pine"
            : isMatched
              ? "bg-pine-soft font-bold text-pine ring-1 ring-inset ring-pine-border"
              : row.isFlaggedInactive
                ? "bg-danger-soft/70 font-semibold text-danger hover:bg-danger-soft"
                : cell.isEmpty
                  ? "text-faint hover:bg-surface hover:text-ink hover:shadow-[var(--shadow-card)]"
                  : "bg-surface/85 font-bold text-ink-strong shadow-[var(--shadow-card)] hover:bg-surface hover:ring-1 hover:ring-pine-border"
        } ${isDimmed && !isOpen ? "opacity-40" : ""}`}
      >
        {isSaving ? (
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-pine" aria-hidden />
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
  const showSidebarCoverage = isDesktop && (!isFairnessPinned || isUltraWide);
  const showInlineStripCoverage = isDesktop && isFairnessPinned && !isUltraWide;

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
            {publishSummary.inactiveAssignments.map(({ dutyType, student }) => {
              const busy = pendingOverrides.has(student.id);
              return (
                <li
                  key={`${dutyType.id}:${student.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-sm shadow-[var(--shadow-card)]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{fullName(student)}</span>
                    <Badge tone="danger">{t("duties.badges.inactive")}</Badge>
                    <span className="inline-flex items-center gap-1 text-xs text-mute">
                      <span>·</span>
                      <span className="rounded-full bg-sunken px-1.5 py-0.5 font-bold text-ink-strong">
                        {dutyType.code}
                      </span>
                      <span>{dutyType.name}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemoveInactiveAssignment(dutyType.id, student.id)}
                    className={btn.danger}
                  >
                    {busy ? (
                      <LoaderCircle className="animate-spin" aria-hidden />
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

      {dutyTypes.length === 0 && (
        <Card className="print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-mute">{t("duties.active.noTypesHint")}</p>
            <Link href="/settings#settings-duties" className={btn.secondary}>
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
        groupId={groupId}
        onGroupChange={setGroupId}
        search={search}
        onSearchChange={setSearch}
        unassignedOnly={unassignedOnly}
        onUnassignedOnlyChange={setUnassignedOnly}
        showInactive={showInactive}
        onShowInactiveChange={setShowInactive}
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
                {coverage.unassignedCount > 0 && (
                  <Badge tone="warn">{f.number(coverage.unassignedCount)}</Badge>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleFairness}
              aria-expanded={fairnessOpen}
              className={`${btn.secondary} ${
                fairnessOpen
                  ? "ring-1 ring-inset ring-pine-border !bg-pine-subtle !text-pine"
                  : ""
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

      {highlightedDuty && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-pine-soft px-3.5 py-2 text-xs font-semibold text-pine print:hidden">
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

      {/* Main workspace: Round Matrix + permanent desktop Coverage (+ optional pinned Fairness) */}
      <div
        className={
          isFairnessPinned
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
                coverage={coverage}
                highlightedDutyTypeId={highlightedDutyTypeId}
                onToggleHighlight={handleToggleHighlight}
                onClearHighlight={() => setHighlightedDutyTypeId(null)}
                compact
              />
            </Card>
          )}

          <RoundMatrix
            matrix={matrix}
            highlightedDutyTypeId={highlightedDutyTypeId}
            window={roundWindow}
            onWindowChange={setRoundWindow}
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
              {coverage.unassignedCount > 0 && (
                <Badge tone="warn">{f.number(coverage.unassignedCount)}</Badge>
              )}
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
              <CoveragePanel
                coverage={coverage}
                highlightedDutyTypeId={highlightedDutyTypeId}
                onToggleHighlight={handleToggleHighlight}
                onClearHighlight={() => setHighlightedDutyTypeId(null)}
                compact
              />
            </div>
          </aside>
        )}

        {/* Pinned live Fairness Tally sidebar on wide screens (xl+) */}
        {isFairnessPinned && (
          <aside
            aria-label={t("duties.fairness.title")}
            className="flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)] xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] print:hidden"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="text-sm font-bold text-ink-strong">{t("duties.fairness.title")}</h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setFairnessPinned(false)}
                  aria-label={t("duties.fairness.unpin")}
                  title={t("duties.fairness.unpin")}
                  className={btn.ghostIcon}
                >
                  <PinOff aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => setFairnessOpen(false)}
                  aria-label={t("common.close")}
                  title={t("common.close")}
                  className={`${btn.ghostIcon} -me-1.5`}
                >
                  <X aria-hidden />
                </button>
              </div>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
              <FairnessPanel
                tally={fairnessTally}
                window={fairnessWindow}
                onWindowChange={setFairnessWindow}
                sort={fairnessSort}
                onSortChange={setFairnessSort}
                highlightedDutyTypeId={highlightedDutyTypeId}
                compact
              />
            </div>
          </aside>
        )}
      </div>

      {/* Inline Draft cell picker (desktop popover / mobile bottom sheet) */}
      {activePickerRow && (
        <DraftCellPicker
          key={activePickerRow.student.id}
          student={activePickerRow.student}
          currentDutyIds={draftDutyIdsByStudent.get(activePickerRow.student.id) ?? []}
          dutyTypes={dutyTypes}
          coverage={coverage}
          fairnessMap={fairnessMap}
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
            coverage={coverage}
            highlightedDutyTypeId={highlightedDutyTypeId}
            onToggleHighlight={handleToggleHighlight}
            onClearHighlight={() => setHighlightedDutyTypeId(null)}
          />
        </DutiesDrawer>
      )}

      {/* On-demand live Fairness Tally drawer */}
      {fairnessOpen && !isFairnessPinned && (
        <DutiesDrawer
          title={t("duties.fairness.title")}
          maxWidthClassName="sm:max-w-2xl lg:max-w-3xl"
          headerActions={
            isWideDesktop ? (
              <button
                type="button"
                onClick={() => setFairnessPinned(true)}
                aria-label={t("duties.fairness.pin")}
                title={t("duties.fairness.pin")}
                className={btn.ghostIcon}
              >
                <Pin aria-hidden />
              </button>
            ) : undefined
          }
          onClose={() => setFairnessOpen(false)}
        >
          <FairnessPanel
            tally={fairnessTally}
            window={fairnessWindow}
            onWindowChange={setFairnessWindow}
            sort={fairnessSort}
            onSortChange={setFairnessSort}
            highlightedDutyTypeId={highlightedDutyTypeId}
          />
        </DutiesDrawer>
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
            dutyTypes={allDutyTypes}
            students={students}
            filter={filter}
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
