// Pure keyboard navigation and multi-duty toggle helpers for the inline Draft cell picker.

/** Toggles one Duty type inside a multi-duty selection list (removes if selected, appends if not). */
export function toggleDraftDutySelection(
  currentIds: readonly number[],
  dutyTypeId: number,
): number[] {
  if (currentIds.includes(dutyTypeId)) {
    return currentIds.filter((id) => id !== dutyTypeId);
  }
  return [...currentIds, dutyTypeId];
}

/**
 * A single-duty pick: the picked Duty type replaces the Student's pickable Duties, while the kept
 * ones the picker can't offer again (retired Duty types left on a published plan) stay until the
 * user removes them explicitly.
 */
export function selectSingleDuty(keptIds: readonly number[], dutyTypeId: number): number[] {
  return [...keptIds.filter((id) => id !== dutyTypeId), dutyTypeId];
}

/** Cyclic ArrowUp/ArrowDown option stepping inside the Draft cell picker. */
export function stepCyclicIndex(currentIndex: number, itemCount: number, delta: 1 | -1): number {
  if (itemCount <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= itemCount) {
    return delta > 0 ? 0 : itemCount - 1;
  }
  return (currentIndex + delta + itemCount) % itemCount;
}

/** Bounded row stepping for Enter / Tab / Shift+Tab moving down/up the Draft column. */
export function stepRowIndex(
  currentIndex: number,
  rowCount: number,
  delta: 1 | -1,
): number | null {
  if (rowCount <= 0) return null;
  const next = currentIndex + delta;
  if (next < 0 || next >= rowCount) return null;
  return next;
}

export type PickerFocusRole = "search" | "option" | "control" | "container";

export type PickerKeyIntent =
  | "close"
  | "stepRowNext"
  | "stepRowPrev"
  | "optionNext"
  | "optionPrev"
  | "selectActiveOption"
  | "passthrough";

export type ResolvePickerKeyIntentInput = {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  useSheet: boolean;
  isStudentActive: boolean;
  focusRole: PickerFocusRole;
  atFirstControl: boolean;
  atLastControl: boolean;
  hasActiveOption: boolean;
};

/**
 * Pure keyboard intent resolver for the inline Draft cell picker:
 * - `Escape` always closes.
 * - Desktop `Tab`/`Shift+Tab` lets focus move naturally across the picker's internal controls
 *   (Close, search input, Multiple, Clear) and only steps to the next/previous Student row when
 *   tabbing past the end/start boundary.
 * - `ArrowUp`/`ArrowDown` and `Enter` only drive Duty option selection when focus is inside the
 *   search input or on a Duty option (`role="option"`), never hijacking focused buttons.
 */
export function resolvePickerKeyIntent(input: ResolvePickerKeyIntentInput): PickerKeyIntent {
  if (input.key === "Escape") return "close";

  if (!input.useSheet && input.key === "Tab") {
    if (input.shiftKey) {
      if (input.atFirstControl || input.focusRole === "container") return "stepRowPrev";
      return "passthrough";
    }
    if (input.atLastControl) return "stepRowNext";
    return "passthrough";
  }

  if (!input.isStudentActive) return "passthrough";

  const onSearchOrOption = input.focusRole === "search" || input.focusRole === "option";
  if (!onSearchOrOption) return "passthrough";

  if (input.key === "ArrowDown") return "optionNext";
  if (input.key === "ArrowUp") return "optionPrev";
  if (input.key === "Enter" && !input.isComposing && input.hasActiveOption) {
    return "selectActiveOption";
  }

  return "passthrough";
}
