// Pure, client-safe view-model for the inline Draft cell picker & optimistic draft assignment
// updates on `/duties/draft` (Spec #147, Ticket #152).
import { activeDutyTypes, type DutyType } from "./duty-types-validation";
import { fairnessCountFor, type StudentFairnessMap } from "./fairness-model";
import type { DutyAssignment } from "./plans-model";
import type { CoverageSummary } from "./spreadsheet-model";

export type DraftPickerOption = {
  dutyType: DutyType;
  /** Live active-Student count assigned to this Duty type in the shared draft. */
  draftCount: number;
  /** True when zero active Students are assigned (`draftCount === 0`). */
  isUnassigned: boolean;
  /** This Student's live fairness count for this Duty type in the current Fairness window. */
  fairnessCount: number;
  /** True when this Duty type is currently assigned to this Student in the draft. */
  isSelected: boolean;
};

export type BuildDraftPickerOptionsInput = {
  dutyTypes: readonly DutyType[];
  coverage: CoverageSummary;
  fairnessMap: StudentFairnessMap;
  studentId: number;
  currentDutyIds: readonly number[];
  query: string;
  locale: string;
};

/**
 * Pure immutable update replacing all draft assignments for `studentId` with deduplicated
 * `dutyTypeIds`, leaving every other Student's draft assignments untouched.
 */
export function applyStudentDraftDuties(
  assignments: readonly DutyAssignment[],
  studentId: number,
  dutyTypeIds: readonly number[],
): DutyAssignment[] {
  const next = assignments.filter((a) => a.studentId !== studentId);
  const seen = new Set<number>();
  for (const dutyTypeId of dutyTypeIds) {
    if (seen.has(dutyTypeId)) continue;
    seen.add(dutyTypeId);
    next.push({ dutyTypeId, studentId });
  }
  return next;
}

/**
 * Toggles one Duty type inside a multi-duty selection list (removes if selected, appends if not).
 */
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
 * Computes active Duty options for the inline Draft cell picker with live draft counts,
 * per-Student live fairness counts, selection state, and locale-aware code/name search
 * (ranking exact code matches and code prefix matches first while preserving canonical order).
 */
export function buildDraftPickerOptions(
  input: BuildDraftPickerOptionsInput,
): DraftPickerOption[] {
  const { dutyTypes, coverage, fairnessMap, studentId, currentDutyIds, query, locale } = input;
  const activeTypes = activeDutyTypes(dutyTypes);
  const coverageById = new Map(coverage.rows.map((r) => [r.dutyType.id, r]));
  const selectedSet = new Set(currentDutyIds);
  const needle = query.trim().toLocaleLowerCase(locale);

  const exactCode: DraftPickerOption[] = [];
  const prefixCode: DraftPickerOption[] = [];
  const otherMatches: DraftPickerOption[] = [];

  for (const dutyType of activeTypes) {
    const codeLower = dutyType.code.toLocaleLowerCase(locale);
    const nameLower = dutyType.name.toLocaleLowerCase(locale);

    let bucket: DraftPickerOption[] | null = null;
    if (needle.length === 0) {
      bucket = otherMatches;
    } else if (codeLower === needle) {
      bucket = exactCode;
    } else if (codeLower.startsWith(needle)) {
      bucket = prefixCode;
    } else if (codeLower.includes(needle) || nameLower.includes(needle)) {
      bucket = otherMatches;
    }

    if (!bucket) continue;

    const cov = coverageById.get(dutyType.id);
    const draftCount = cov?.activeCount ?? 0;
    bucket.push({
      dutyType,
      draftCount,
      isUnassigned: draftCount === 0,
      fairnessCount: fairnessCountFor(fairnessMap, studentId, dutyType.id),
      isSelected: selectedSet.has(dutyType.id),
    });
  }

  return [...exactCode, ...prefixCode, ...otherMatches];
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
