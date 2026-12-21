"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Eraser, ListChecks, Search, X } from "lucide-react";
import { Empty, Notice, btn } from "@/components/ui";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Dialog } from "@/components/ui/dialog";
import { Popover, PopoverClose, PopoverContent } from "@/components/ui/popover";
import { Toggle } from "@/components/ui/toggle";
import { COARSE_POINTER, useMediaQuery } from "@/lib/device";
import { useI18n } from "@/lib/i18n/client";
import { dutyAreaHeading, dutyAreaKey, groupByDutyArea, sortByDutyOrder } from "@/modules/duties/duty-order";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import { DutyCode } from "@/modules/duties/duty-code";
import { resolvePickerTabStep, selectSingleDuty, toggleDraftDutySelection } from "@/modules/duties/picker-keys";
import type { DutyPlanStudent } from "@/modules/duties/plans-model";
import { useCellTips } from "@/components/cell-tips";
import {
  buildDraftPickerOptions,
  type CoverageSummary,
  type StudentFairnessMap,
} from "@/modules/duties/workspace-model";
import { Tip } from "@/components/ui/tooltip";

/** One of the two number columns of a Duty's row, and its heading above the list. */
const NUMBER_COLUMN = "flex w-14 shrink-0 justify-center";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type PickerProps = {
  student: DutyPlanStudent;
  currentDutyIds: readonly number[];
  dutyTypes: readonly DutyType[];
  coverage: CoverageSummary;
  fairnessMap: StudentFairnessMap;
  onSave: (
    dutyTypeIds: readonly number[],
    options: { advanceRow?: 1 | -1; close?: boolean },
  ) => void;
  onClose: (restoreFocus?: boolean) => void;
  /** What an inactive Student's picker says; defaults to the draft's wording. */
  inactiveNote?: string;
};

/** Where the picker's Student is in the list (0-based), shown by the phone sheet. */
type PickerPosition = { index: number; total: number };

/**
 * Inline Draft cell picker for `/duties/draft` (Spec #147, Ticket #152):
 * - Desktop: a popover on the Draft cell (`anchorEl`) with a search over the Duty list (ArrowUp /
 *   ArrowDown, Enter to assign & advance down, Tab / Shift+Tab past its controls to the next or
 *   previous row, Escape to close), a multi-duty toggle, and one-click `Clear (-)`.
 * - Mobile / coarse pointer: swipe-to-close bottom sheet (`<Dialog swipeToClose>`). A tap assigns
 *   and moves the sheet on to the next Student (Ticket #337); it says which Student of how many it
 *   is on, steps back or skips ahead, and closes with Done, its X or a swipe.
 *
 * Render one picker and change its `student` and `anchorEl` to move it to another row: a second
 * popover mounting while the first unmounts would lose the focus the first one hands back.
 */
export function DraftCellPicker({
  anchorEl,
  onStepRow,
  position,
  ...props
}: PickerProps & {
  anchorEl: HTMLElement | null;
  onStepRow: (delta: 1 | -1) => void;
  position?: PickerPosition;
}) {
  const { student, onClose } = props;
  const { t } = useI18n();
  const isNarrow = useMediaQuery("(width < 40rem)");
  const isCoarse = useMediaQuery(COARSE_POINTER);
  const useSheet = isNarrow || isCoarse;

  const contentRef = useRef<HTMLDivElement>(null);
  // The Student whose row was already left, so one Tab steps one row.
  const steppedFrom = useRef<number | null>(null);

  const title = t("duties.draft.pickerTitle", {
    student: t("common.fullName", { first: student.firstName, last: student.lastName }),
  });

  // The picker's content is replaced on its way to another row: the popover itself keeps the
  // focus meanwhile, so focus doesn't fall out of it.
  const holdFocus = () => contentRef.current?.focus({ preventScroll: true });

  const stepRow = (delta: 1 | -1) => {
    if (steppedFrom.current === student.id) return;
    steppedFrom.current = student.id;
    holdFocus();
    onStepRow(delta);
  };

  const handleTab = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Tab") return;
    const container = e.currentTarget;
    const focusables = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    const index = focusables.indexOf(e.target as HTMLElement);
    const step = resolvePickerTabStep({
      shiftKey: e.shiftKey,
      atFirstControl: focusables.length === 0 || index === 0 || e.target === container,
      atLastControl: focusables.length === 0 || index === focusables.length - 1,
    });
    if (step === null) return;
    e.preventDefault();
    stepRow(step);
  };

  // On a phone the sheet moves on by itself; its search takes focus only when the sheet opens,
  // so the on-screen keyboard doesn't come back over the list for every Student.
  const [sheetMoved, setSheetMoved] = useState(false);

  const body = (
    <PickerBody
      key={student.id}
      {...props}
      useSheet={useSheet}
      focusSearch={!(useSheet && sheetMoved)}
      onDone={useSheet ? () => onClose(true) : undefined}
      onSave={(ids, options) => {
        if (useSheet && options.advanceRow) setSheetMoved(true);
        props.onSave(ids, options);
      }}
      containerRef={contentRef}
      holdFocus={holdFocus}
    />
  );

  if (useSheet) {
    const step = (delta: 1 | -1) => {
      setSheetMoved(true);
      onStepRow(delta);
    };
    return (
      <Dialog title={title} onClose={() => onClose(true)} swipeToClose>
        <div ref={contentRef} tabIndex={-1} className="flex max-h-[65dvh] flex-col gap-3 outline-none">
          {position && (
            <div className="flex shrink-0 items-center justify-between gap-2 rounded-full bg-sunken p-1">
              <Tip label={t("duties.draft.pickerPrevious")}>
                {/* Not `disabled`: a disabled button can't be reached to show its tip. */}
                <Button
                  variant="ghostIcon"
                  onClick={() => {
                    if (position.index > 0) step(-1);
                  }}
                  aria-disabled={position.index === 0 || undefined}
                  aria-label={t("duties.draft.pickerPrevious")}
                  className="!size-9 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                >
                  <ChevronLeft aria-hidden className="rtl:rotate-180" />
                </Button>
              </Tip>
              <p aria-live="polite" className="min-w-0 truncate text-xs font-bold text-ink-strong tabular-nums">
                {t("duties.draft.pickerProgress", { index: position.index + 1, total: position.total })}
              </p>
              <Tip label={t("duties.draft.pickerNext")}>
                <Button
                  variant="ghostIcon"
                  onClick={() => step(1)}
                  aria-label={t("duties.draft.pickerNext")}
                  className="!size-9"
                >
                  <ChevronRight aria-hidden className="rtl:rotate-180" />
                </Button>
              </Tip>
            </div>
          )}
          {body}
        </div>
      </Dialog>
    );
  }

  if (!anchorEl) return null;

  return (
    <Popover
      open
      onOpenChange={(open, details) => {
        if (open) return;
        const { reason, event } = details;
        // Alt-tabbing away isn't a decision about the cell.
        if (reason === "window-blur") return details.cancel();
        // The cell is the picker's own button: its click closes the picker, so a press or focus
        // landing on it must not close it first (the click would then open it again).
        const landedOn = event?.type === "focusout" ? (event as FocusEvent).relatedTarget : event?.target;
        if (landedOn instanceof Node && anchorEl.contains(landedOn)) return details.cancel();
        if (reason === "focus-out" && event instanceof KeyboardEvent && event.key === "Tab") {
          details.cancel();
          stepRow(event.shiftKey ? -1 : 1);
          return;
        }
        onClose(reason === "escape-key" || reason === "close-press");
      }}
    >
      <PopoverContent
        ref={contentRef}
        anchor={anchorEl}
        align="end"
        collisionPadding={12}
        aria-label={title}
        onKeyDown={handleTab}
        className="flex max-h-[clamp(12.5rem,var(--available-height),27.5rem)] w-[min(22rem,calc(100vw-1.5rem))] flex-col overflow-hidden print:hidden"
      >
        <div className="mb-2 flex shrink-0 items-center justify-between gap-2 border-b border-line pb-2">
          <p className="min-w-0 truncate text-xs font-bold text-ink-strong">
            {t("common.fullName", { first: student.firstName, last: student.lastName })}
          </p>
          <Tip label={t("common.close")}>
            <PopoverClose
              aria-label={t("common.close")}
              className={`${btn.ghostIcon} -me-1 !size-7`}
            >
              <X className="size-3.5" aria-hidden />
            </PopoverClose>
          </Tip>
        </div>
        {body}
      </PopoverContent>
    </Popover>
  );
}

/** One Student's picker content; keyed by Student, so each starts with an empty search. */
function PickerBody({
  student,
  currentDutyIds,
  dutyTypes,
  coverage,
  fairnessMap,
  onSave,
  onClose,
  inactiveNote,
  useSheet,
  focusSearch,
  onDone,
  containerRef,
  holdFocus,
}: PickerProps & {
  useSheet: boolean;
  focusSearch: boolean;
  /** The sheet's own way out, beside Clear. */
  onDone?: () => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  holdFocus: () => void;
}) {
  const { locale, t, f } = useI18n();
  const [query, setQuery] = useState("");
  const [multiMode, setMultiMode] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const { tipHandlers, tooltip } = useCellTips();
  // Read once, on arriving at a Student (the body is keyed by Student): the sheet moving on
  // mustn't take focus from the search the person tapped into.
  const [focusSearchOnArrival] = useState(focusSearch);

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
    // Options arrive search-ranked; keep that order so the arrow keys follow what is shown.
    () => groupByDutyArea(options, (opt) => opt.dutyType, { preserveInputOrder: true }),
    [options],
  );

  // A popover rendered open doesn't take focus by itself, and neither does a picker moved to
  // another row: the search takes it, or the popover for an inactive Student, who has none.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      (student.isActive && focusSearchOnArrival ? searchRef.current : containerRef.current)?.focus({
        preventScroll: true,
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [student.isActive, containerRef, focusSearchOnArrival]);

  const handleAction = (dutyTypeId: number, fromKeyboard: boolean) => {
    if (multiMode) {
      onSave(toggleDraftDutySelection(currentDutyIds, dutyTypeId), { close: false });
      return;
    }
    // Kept Duties (retired Duty types on a published plan) stay unless removed explicitly.
    const nextIds = selectSingleDuty(
      keptDuties.map((d) => d.id),
      dutyTypeId,
    );
    // Enter, and a tap on the phone sheet, assign and move on to the next Student.
    if (fromKeyboard || useSheet) {
      holdFocus();
      onSave(nextIds, { advanceRow: 1 });
    } else {
      onSave(nextIds, { close: true });
    }
  };

  const handleClear = () => {
    onSave([], { close: true });
  };

  const keptList = keptDuties.length > 0 && (
    <div className="flex flex-col gap-1">
      <p className="px-0.5 text-[0.6875rem] font-bold text-mute">{t("duties.planEdit.pickerKept")}</p>
      <ul className="flex flex-wrap gap-1">
        {keptDuties.map((d) => (
          <li key={d.id}>
            <Tip label={t("duties.planEdit.pickerRemove", { duty: d.name })}>
              <Button
                onClick={() => onSave(currentDutyIds.filter((id) => id !== d.id), { close: false })}
                aria-label={t("duties.planEdit.pickerRemove", { duty: d.name })}
                className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full bg-surface ps-1 pe-2.5 py-1 text-xs shadow-[var(--shadow-card)] hover:bg-surface-hover"
              >
                <DutyCode code={d.code} tone={d.retiredAt !== null ? "retired" : "default"} />
                <span className="max-w-40 truncate font-medium text-mute">{d.name}</span>
                <X className="size-3.5" aria-hidden />
              </Button>
            </Tip>
          </li>
        ))}
      </ul>
    </div>
  );

  return !student.isActive ? (
    <div className="flex flex-col gap-3">
      <Notice tone="danger">{inactiveNote ?? t("duties.draft.pickerInactiveNote")}</Notice>
      {keptList}
      <div className="flex items-center justify-end gap-2">
        <Button variant="danger" onClick={handleClear} disabled={currentDutyIds.length === 0}>
          <Eraser aria-hidden />
          <span>{t("duties.draft.pickerClear")}</span>
        </Button>
        {onDone && (
          <Button variant="secondary" onClick={onDone}>
            {t("common.done")}
          </Button>
        )}
      </div>
    </div>
  ) : (
    // The Duty list is ranked by `buildDraftPickerOptions`, so the Command doesn't filter it again.
    <Command
      filter={false}
      query={query}
      onQueryChange={(next, details) => {
        // Escape closes the picker at once, instead of first emptying the search.
        if (details.reason === "escape-key") {
          details.cancel();
          onClose(true);
          return;
        }
        setQuery(next);
      }}
      onAction={(value, details) => handleAction(Number(value), details.event?.type === "keydown")}
      className="flex min-h-0 flex-1 flex-col gap-2.5"
    >
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-faint"
          />
          <CommandInput
            ref={searchRef}
            data-autofocus
            aria-label={t("duties.draft.pickerSearchLabel")}
            placeholder={t("duties.draft.pickerSearchPlaceholder")}
            className="!min-h-8 w-full rounded-full !py-1 ps-8 pe-3 text-xs"
          />
        </div>

        <Toggle
          pressed={multiMode}
          onPressedChange={setMultiMode}
          className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full bg-sunken px-2.5 py-1 text-xs font-semibold text-mute transition-colors hover:text-ink data-pressed:bg-pine data-pressed:text-on-pine data-pressed:hover:bg-pine-hover data-pressed:hover:text-on-pine"
        >
          <ListChecks className="size-3.5" aria-hidden />
          <span>{t("duties.draft.pickerMultiMode")}</span>
        </Toggle>
      </div>

      {multiMode && (
        <p className="px-0.5 text-[0.75rem] text-mute">{t("duties.draft.pickerMultiHint")}</p>
      )}

      {keptList}

      {coverage.totalDutyTypes === 0 ? (
        <Empty>{t("duties.active.noActiveTypes")}</Empty>
      ) : (
        <CommandEmpty>{t("duties.draft.pickerNoMatch")}</CommandEmpty>
      )}
      {options.length > 0 && (
        // The numbers' column headings, for the eye: each number has its own spoken label.
        <div aria-hidden="true" className="flex shrink-0 items-end gap-2 px-2 pe-2.5 text-[0.6875rem] leading-tight font-bold text-mute">
          <span className="flex-1" />
          <span className={`${NUMBER_COLUMN} text-center`}>{t("duties.draft.pickerFairnessColumn")}</span>
          <span className={`${NUMBER_COLUMN} text-center`}>{t("duties.draft.pickerDraftColumn")}</span>
          <span className="size-4 shrink-0" />
        </div>
      )}
      <CommandList {...tipHandlers} className="flex min-h-0 flex-1 flex-col gap-0.5 pe-0.5">
        {groupedOptions.groups.map((group, groupIdx) => (
          <CommandGroup key={dutyAreaKey(group)} className="flex flex-col gap-0.5">
            {groupedOptions.showHeaders && (
              <CommandGroupLabel className={groupIdx === 0 ? "pt-0.5" : "pt-2"}>
                {dutyAreaHeading(group, t)}
              </CommandGroupLabel>
            )}
            {group.items.map((opt) => {
              const fairnessTitle = t("duties.draft.pickerFairnessTitle", {
                count: opt.fairnessCount,
              });
              const assignedTitle = t("duties.coverage.assignedCount", { count: opt.draftCount });

              return (
                <CommandItem
                  key={opt.dutyType.id}
                  value={String(opt.dutyType.id)}
                  className={opt.isSelected ? "bg-pine-subtle/70" : ""}
                >
                  <DutyCode
                    code={opt.dutyType.code}
                    tone={opt.isSelected ? "selected" : opt.isUnassigned ? "unassigned" : "default"}
                  />

                  <span
                    data-tip={opt.dutyType.name}
                    data-tip-overflow
                    className={`min-w-0 flex-1 truncate text-xs sm:text-sm ${
                      opt.isSelected ? "font-bold text-pine" : "font-medium text-ink"
                    }`}
                  >
                    {opt.dutyType.name}
                  </span>

                  {/* The Student's live fairness count (0×, 1×, …), under "This period" */}
                  <span className={NUMBER_COLUMN}>
                    <span
                      data-tip={fairnessTitle}
                      aria-label={fairnessTitle}
                      className={`inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[0.6875rem] font-bold tabular-nums ${
                        opt.fairnessCount === 0 ? "bg-ok-soft text-ok" : "bg-sunken text-mute"
                      }`}
                    >
                      {t("duties.draft.pickerFairnessBadge", { count: f.number(opt.fairnessCount) })}
                    </span>
                  </span>

                  {/* How many Students have it in the draft, under "In draft" */}
                  <span className={NUMBER_COLUMN}>
                    <span
                      data-tip={assignedTitle}
                      aria-label={assignedTitle}
                      className={`inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums ${
                        opt.isUnassigned ? "bg-warn-soft text-warn" : "bg-sunken text-ink"
                      }`}
                    >
                      {f.number(opt.draftCount)}
                    </span>
                  </span>

                  {/* The list's `aria-selected` marks the highlighted Duty, so the assigned one says so in words. */}
                  <span className="inline-flex size-4 shrink-0 items-center justify-center">
                    {opt.isSelected && (
                      <>
                        <Check className="size-3.5 text-pine" aria-hidden />
                        <span className="sr-only">{t("duties.draft.pickerAssigned")}</span>
                      </>
                    )}
                  </span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
      </CommandList>
      {tooltip}

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line pt-2">
        <Button
          variant="ghost"
          onClick={handleClear}
          disabled={currentDutyIds.length === 0}
          className="!min-h-8 !px-2.5 !py-1 !text-xs"
        >
          <Eraser className="size-3.5" aria-hidden />
          <span>{t("duties.draft.pickerClear")}</span>
        </Button>

        {onDone ? (
          <Button variant="secondary" onClick={onDone} className="!min-h-9 !px-4">
            {t("common.done")}
          </Button>
        ) : (
          !useSheet && (
            <span className="truncate text-[0.6875rem] text-faint">
              {t("duties.draft.pickerKeyboardHint")}
            </span>
          )
        )}
      </div>
    </Command>
  );
}
