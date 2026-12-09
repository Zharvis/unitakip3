"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Eraser, ListChecks, Search, X } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { Empty, Notice, btn, input } from "@/components/ui";
import { COARSE_POINTER, useMediaQuery } from "@/lib/device";
import { useI18n } from "@/lib/i18n/client";
import { groupByDutyArea, sortByDutyOrder } from "@/modules/duties/duty-order";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import {
  resolvePickerKeyIntent,
  selectSingleDuty,
  stepCyclicIndex,
  toggleDraftDutySelection,
} from "@/modules/duties/picker-keys";
import type { DutyPlanStudent } from "@/modules/duties/plans-model";
import {
  buildDraftPickerOptions,
  type CoverageSummary,
  type StudentFairnessMap,
} from "@/modules/duties/workspace-model";

const POPOVER_WIDTH = 352;
const POPOVER_GAP = 6;
const POPOVER_EDGE = 12;

const FOCUSABLE_SELECTOR =
  'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type PopoverPlace = {
  left: number;
  width: number;
  maxHeight: number;
} & ({ top: number } | { bottom: number });

/**
 * Anchors the Draft cell picker below the cell (or above when bottom space is tight), aligning to
 * the cell's trailing edge so the rightmost Draft column never clips past the viewport edge.
 */
function placePopover(anchor: HTMLElement): PopoverPlace {
  const rect = anchor.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const width = Math.min(POPOVER_WIDTH, vw - 2 * POPOVER_EDGE);
  const isRtl = getComputedStyle(anchor).direction === "rtl";
  const preferredLeft = isRtl ? rect.left : rect.right - width;
  const left = Math.min(Math.max(POPOVER_EDGE, preferredLeft), vw - width - POPOVER_EDGE);
  const below = vh - rect.bottom - POPOVER_GAP - POPOVER_EDGE;
  const above = rect.top - POPOVER_GAP - POPOVER_EDGE;

  if (below < 290 && above > below) {
    return {
      left,
      width,
      bottom: vh - rect.top + POPOVER_GAP,
      maxHeight: Math.max(200, Math.min(440, above)),
    };
  }
  return {
    left,
    width,
    top: rect.bottom + POPOVER_GAP,
    maxHeight: Math.max(200, Math.min(440, below)),
  };
}

/**
 * Inline Draft cell picker for `/duties/draft` (Spec #147, Ticket #152):
 * - Desktop: anchored floating popover beside the Draft cell with search, keyboard navigation
 *   (ArrowUp/ArrowDown, Enter to assign & advance down, Tab/Shift+Tab across rows, Escape to close),
 *   compact multi-duty toggle, and one-click `Clear (-)`.
 * - Mobile / coarse pointer: swipe-to-close bottom sheet (`<Dialog swipeToClose>`).
 */
export function DraftCellPicker({
  student,
  currentDutyIds,
  dutyTypes,
  coverage,
  fairnessMap,
  anchorEl,
  onSave,
  onStepRow,
  onClose,
  inactiveNote,
}: {
  student: DutyPlanStudent;
  currentDutyIds: readonly number[];
  dutyTypes: readonly DutyType[];
  coverage: CoverageSummary;
  fairnessMap: StudentFairnessMap;
  anchorEl: HTMLElement | null;
  onSave: (
    dutyTypeIds: readonly number[],
    options: { advanceRow?: 1 | -1; close?: boolean },
  ) => void;
  onStepRow: (delta: 1 | -1) => void;
  onClose: (restoreFocus?: boolean) => void;
  /** What an inactive Student's picker says; defaults to the draft's wording. */
  inactiveNote?: string;
}) {
  const { locale, t, f } = useI18n();
  const isNarrow = useMediaQuery("(width < 40rem)");
  const isCoarse = useMediaQuery(COARSE_POINTER);
  const useSheet = isNarrow || isCoarse;

  const [query, setQuery] = useState("");
  const [multiMode, setMultiMode] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [place, setPlace] = useState<PopoverPlace | null>(null);

  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const listboxId = useId();

  const studentName = t("common.fullName", {
    first: student.firstName,
    last: student.lastName,
  });

  const options = useMemo(
    () =>
      buildDraftPickerOptions({
        dutyTypes,
        coverage,
        fairnessMap,
        studentId: student.id,
        currentDutyIds,
        query,
        locale,
      }),
    [dutyTypes, coverage, fairnessMap, student.id, currentDutyIds, query, locale],
  );

  // Assigned Duties the picker can't offer again (retired Duty types, or all of an inactive
  // Student's): listed on their own so each can still be removed.
  const keptDuties = useMemo(
    () =>
      sortByDutyOrder(
        dutyTypes.filter((d) => currentDutyIds.includes(d.id) && (!student.isActive || d.retiredAt !== null)),
      ),
    [dutyTypes, currentDutyIds, student.isActive],
  );

  const groupedOptions = useMemo(
    // Options arrive search-ranked; keep that order so headers match the keyboard index.
    () => groupByDutyArea(options, (opt) => opt.dutyType, { preserveInputOrder: true }),
    [options],
  );

  const optionIndexById = useMemo(
    () => new Map(options.map((opt, idx) => [opt.dutyType.id, idx])),
    [options],
  );

  const safeActiveIndex =
    options.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), options.length - 1);

  const activeOptionId =
    safeActiveIndex >= 0 ? `${listboxId}-opt-${options[safeActiveIndex].dutyType.id}` : undefined;

  // Position the desktop popover cleanly relative to the clicked Draft cell and keep it aligned on
  // viewport resize or outer scroll.
  useLayoutEffect(() => {
    if (useSheet || !anchorEl) return;
    const reposition = () => setPlace(placePopover(anchorEl));
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, { capture: true, passive: true });
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, { capture: true });
    };
  }, [useSheet, anchorEl]);

  // Auto-focus search input for active Students, or popover container for inactive Students so
  // keyboard navigation (Tab / Escape) stays fluid across every row.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (student.isActive) {
        searchRef.current?.focus({ preventScroll: true });
      } else {
        popoverRef.current?.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [student.isActive, useSheet]);

  // Dismiss desktop popover on click outside.
  useEffect(() => {
    if (useSheet) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onClose(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [useSheet, anchorEl, onClose]);

  const scrollOptionIntoView = (dutyTypeId: number) => {
    optionRefs.current.get(dutyTypeId)?.scrollIntoView({ block: "nearest" });
  };

  const handleOptionSelect = (dutyTypeId: number, opts: { fromKeyboardEnter?: boolean } = {}) => {
    if (!student.isActive) return;
    if (multiMode) {
      const nextIds = toggleDraftDutySelection(currentDutyIds, dutyTypeId);
      onSave(nextIds, { close: false });
      return;
    }
    // Kept Duties (retired Duty types on a published plan) stay unless removed explicitly.
    const nextIds = selectSingleDuty(
      keptDuties.map((d) => d.id),
      dutyTypeId,
    );
    if (opts.fromKeyboardEnter) {
      onSave(nextIds, { advanceRow: 1 });
    } else {
      onSave(nextIds, { close: true });
    }
  };

  const handleClear = () => {
    onSave([], { close: true });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const container = popoverRef.current;
    const target = e.target as HTMLElement | null;
    const focusables = container
      ? Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      : [];
    const focusIndex = target ? focusables.indexOf(target) : -1;
    const atFirstControl = focusables.length === 0 || focusIndex === 0;
    const atLastControl = focusables.length === 0 || focusIndex === focusables.length - 1;
    const focusRole =
      target === searchRef.current
        ? "search"
        : target?.getAttribute("role") === "option"
          ? "option"
          : target === container
            ? "container"
            : "control";

    const intent = resolvePickerKeyIntent({
      key: e.key,
      shiftKey: e.shiftKey,
      isComposing: e.nativeEvent.isComposing,
      useSheet,
      isStudentActive: student.isActive,
      focusRole,
      atFirstControl,
      atLastControl,
      hasActiveOption: safeActiveIndex >= 0 && Boolean(options[safeActiveIndex]),
    });

    switch (intent) {
      case "close":
        e.preventDefault();
        e.stopPropagation();
        onClose(true);
        return;
      case "stepRowNext":
        e.preventDefault();
        onStepRow(1);
        return;
      case "stepRowPrev":
        e.preventDefault();
        onStepRow(-1);
        return;
      case "optionNext": {
        e.preventDefault();
        const next = stepCyclicIndex(safeActiveIndex, options.length, 1);
        setActiveIndex(next);
        if (next >= 0) scrollOptionIntoView(options[next].dutyType.id);
        return;
      }
      case "optionPrev": {
        e.preventDefault();
        const next = stepCyclicIndex(safeActiveIndex, options.length, -1);
        setActiveIndex(next);
        if (next >= 0) scrollOptionIntoView(options[next].dutyType.id);
        return;
      }
      case "selectActiveOption":
        if (safeActiveIndex >= 0 && options[safeActiveIndex]) {
          e.preventDefault();
          handleOptionSelect(options[safeActiveIndex].dutyType.id, { fromKeyboardEnter: true });
        }
        return;
      case "passthrough":
        return;
    }
  };

  const keptList = keptDuties.length > 0 && (
    <div className="flex flex-col gap-1">
      <p className="px-0.5 text-[0.6875rem] font-bold text-mute">{t("duties.planEdit.pickerKept")}</p>
      <ul className="flex flex-wrap gap-1">
        {keptDuties.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => onSave(currentDutyIds.filter((id) => id !== d.id), { close: false })}
              aria-label={t("duties.planEdit.pickerRemove", { duty: d.name })}
              title={t("duties.planEdit.pickerRemove", { duty: d.name })}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full bg-sunken px-2.5 py-1 text-xs font-semibold text-ink hover:bg-surface-hover"
            >
              <span>{d.code}</span>
              <span className="max-w-40 truncate font-medium text-mute">{d.name}</span>
              <X className="size-3.5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  const pickerBody = !student.isActive ? (
    <div className="flex flex-col gap-3">
      <Notice tone="danger">{inactiveNote ?? t("duties.draft.pickerInactiveNote")}</Notice>
      {keptList}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleClear}
          disabled={currentDutyIds.length === 0}
          className={btn.danger}
        >
          <Eraser aria-hidden />
          <span>{t("duties.draft.pickerClear")}</span>
        </button>
      </div>
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      {/* Search + Multi-duty toggle row */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-faint"
          />
          <input
            ref={searchRef}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            aria-label={t("duties.draft.pickerSearchLabel")}
            placeholder={t("duties.draft.pickerSearchPlaceholder")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            className={`${input} !min-h-8 w-full rounded-full !py-1 ps-8 pe-3 text-xs`}
          />
        </div>

        <button
          type="button"
          aria-pressed={multiMode}
          onClick={() => setMultiMode((m) => !m)}
          className={`inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
            multiMode
              ? "bg-pine text-on-pine hover:bg-pine-hover"
              : "bg-sunken text-mute hover:text-ink"
          }`}
        >
          <ListChecks className="size-3.5" aria-hidden />
          <span>{t("duties.draft.pickerMultiMode")}</span>
        </button>
      </div>

      {multiMode && (
        <p className="px-0.5 text-[0.75rem] text-mute">{t("duties.draft.pickerMultiHint")}</p>
      )}

      {keptList}

      {/* Active Duty options list */}
      {coverage.totalDutyTypes === 0 ? (
        <Empty>{t("duties.active.noActiveTypes")}</Empty>
      ) : options.length === 0 ? (
        <p className="py-4 text-center text-xs text-mute">{t("duties.draft.pickerNoMatch")}</p>
      ) : (
        <div
          id={listboxId}
          role="listbox"
          aria-multiselectable={multiMode || undefined}
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain pe-0.5"
        >
          {groupedOptions.groups.map((group, groupIdx) => (
            <div key={group.areaId} role="presentation" className="flex flex-col gap-0.5">
              {groupedOptions.showHeaders && (
                <div
                  role="presentation"
                  aria-hidden="true"
                  className={`px-2 pb-0.5 text-[0.6875rem] font-bold text-mute ${
                    groupIdx === 0 ? "pt-0.5" : "pt-2"
                  }`}
                >
                  {group.areaName}
                </div>
              )}
              {group.items.map((opt) => {
                const idx = optionIndexById.get(opt.dutyType.id) ?? 0;
                const isHighlighted = idx === safeActiveIndex;
                const fairnessText = t("duties.draft.pickerFairnessBadge", {
                  count: f.number(opt.fairnessCount),
                });
                const fairnessTitle = t("duties.draft.pickerFairnessTitle", {
                  count: opt.fairnessCount,
                });
                const optionId = `${listboxId}-opt-${opt.dutyType.id}`;

                return (
                  <button
                    key={opt.dutyType.id}
                    id={optionId}
                    ref={(el) => {
                      if (el) optionRefs.current.set(opt.dutyType.id, el);
                      else optionRefs.current.delete(opt.dutyType.id);
                    }}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={opt.isSelected}
                    onFocus={() => setActiveIndex(idx)}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleOptionSelect(opt.dutyType.id)}
                    className={`flex w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-start transition-colors ${
                      isHighlighted
                        ? "bg-pine-soft/70"
                        : opt.isSelected
                          ? "bg-pine-subtle/70"
                          : "hover:bg-surface-hover"
                    }`}
                  >
                    {/* [Code] pill */}
                    <span
                      className={`inline-flex min-w-10 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold ${
                        opt.isSelected
                          ? "bg-pine text-on-pine"
                          : opt.isUnassigned
                            ? "bg-warn-soft text-warn"
                            : "bg-sunken text-ink-strong"
                      }`}
                    >
                      {opt.dutyType.code}
                    </span>

                    {/* Full Duty name */}
                    <span
                      title={opt.dutyType.name}
                      className={`min-w-0 flex-1 truncate text-xs sm:text-sm ${
                        opt.isSelected ? "font-bold text-pine" : "font-medium text-ink"
                      }`}
                    >
                      {opt.dutyType.name}
                    </span>

                    {/* Student's live fairness badge (0×, 1×, …) */}
                    <span
                      title={fairnessTitle}
                      aria-label={fairnessTitle}
                      className={`inline-flex shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[0.6875rem] font-bold tabular-nums ${
                        opt.fairnessCount === 0
                          ? "bg-ok-soft text-ok"
                          : "bg-sunken text-mute"
                      }`}
                    >
                      {fairnessText}
                    </span>

                    {/* Live draft assigned count (0 highlighted amber) */}
                    <span
                      title={t("duties.coverage.assignedCount", { count: opt.draftCount })}
                      aria-label={t("duties.coverage.assignedCount", { count: opt.draftCount })}
                      className={`inline-flex min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums ${
                        opt.isUnassigned ? "bg-warn-soft text-warn" : "bg-sunken text-ink"
                      }`}
                    >
                      {f.number(opt.draftCount)}
                    </span>

                    {/* Selected indicator */}
                    <span className="inline-flex size-4 shrink-0 items-center justify-center">
                      {opt.isSelected && <Check className="size-3.5 text-pine" aria-hidden />}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* Footer: one-click Clear (-) + keyboard hint */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line pt-2">
        <button
          type="button"
          onClick={handleClear}
          disabled={currentDutyIds.length === 0}
          className={`${btn.ghost} !min-h-8 !px-2.5 !py-1 !text-xs`}
        >
          <Eraser className="size-3.5" aria-hidden />
          <span>{t("duties.draft.pickerClear")}</span>
        </button>

        {!useSheet && (
          <span className="truncate text-[0.6875rem] text-faint">
            {t("duties.draft.pickerKeyboardHint")}
          </span>
        )}
      </div>
    </div>
  );

  if (useSheet) {
    return (
      <Dialog
        title={t("duties.draft.pickerTitle", { student: studentName })}
        onClose={() => onClose(true)}
        swipeToClose
      >
        <div onKeyDown={handleKeyDown} className="flex max-h-[65dvh] flex-col">
          {pickerBody}
        </div>
      </Dialog>
    );
  }

  if (!place || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={popoverRef}
      tabIndex={-1}
      role="dialog"
      aria-label={t("duties.draft.pickerTitle", { student: studentName })}
      onKeyDown={handleKeyDown}
      style={place}
      className="fixed z-50 flex flex-col overflow-hidden rounded-[var(--radius-room)] bg-surface p-3 text-ink shadow-[var(--shadow-lift)] outline-none print:hidden"
    >
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2 border-b border-line pb-2">
        <p className="min-w-0 truncate text-xs font-bold text-ink-strong">{studentName}</p>
        <button
          type="button"
          onClick={() => onClose(true)}
          aria-label={t("common.close")}
          title={t("common.close")}
          className={`${btn.ghostIcon} -me-1 !size-7`}
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
      {pickerBody}
    </div>,
    document.body,
  );
}
