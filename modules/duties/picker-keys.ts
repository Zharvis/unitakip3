// Pure row-stepping and multi-duty toggle helpers for the inline Draft cell picker.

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

/**
 * Whether Tab leaves the desktop Draft cell picker for another Student row: focus moves through
 * the picker's own controls (Close, search, Multiple, Clear) first, and only Tab past the last one,
 * or Shift+Tab before the first, steps to the next or previous row. Null: Tab stays in the picker.
 */
export function resolvePickerTabStep(input: {
  shiftKey: boolean;
  atFirstControl: boolean;
  atLastControl: boolean;
}): 1 | -1 | null {
  if (input.shiftKey) return input.atFirstControl ? -1 : null;
  return input.atLastControl ? 1 : null;
}
