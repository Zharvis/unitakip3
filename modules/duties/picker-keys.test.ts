import { describe, expect, test } from "vitest";
import {
  resolvePickerKeyIntent,
  selectSingleDuty,
  stepCyclicIndex,
  stepRowIndex,
  toggleDraftDutySelection,
} from "./picker-keys";

describe("picker-keys", () => {
  test("toggleDraftDutySelection adds and removes Duty ids without mutating input", () => {
    expect(toggleDraftDutySelection([], 2)).toEqual([2]);
    expect(toggleDraftDutySelection([2], 5)).toEqual([2, 5]);
    expect(toggleDraftDutySelection([2, 5], 2)).toEqual([5]);
    expect(toggleDraftDutySelection([5], 5)).toEqual([]);
  });

  test("selectSingleDuty replaces the pickable Duties but keeps the kept ones (retired Duty types)", () => {
    expect(selectSingleDuty([9], 2)).toEqual([9, 2]);
  });

  test("stepCyclicIndex wraps cleanly through options and returns -1 for empty lists", () => {
    expect(stepCyclicIndex(0, 0, 1)).toBe(-1);
    expect(stepCyclicIndex(-1, 3, 1)).toBe(0);
    expect(stepCyclicIndex(-1, 3, -1)).toBe(2);
    expect(stepCyclicIndex(0, 3, 1)).toBe(1);
    expect(stepCyclicIndex(2, 3, 1)).toBe(0);
    expect(stepCyclicIndex(0, 3, -1)).toBe(2);
  });

  test("stepRowIndex advances down/up visible rows and returns null at boundaries", () => {
    expect(stepRowIndex(0, 3, 1)).toBe(1);
    expect(stepRowIndex(2, 3, 1)).toBeNull();
    expect(stepRowIndex(1, 3, -1)).toBe(0);
    expect(stepRowIndex(0, 3, -1)).toBeNull();
    expect(stepRowIndex(0, 0, 1)).toBeNull();
  });

  test("resolvePickerKeyIntent only intercepts Enter on search/option and lets Tab reach internal controls before stepping rows", () => {
    const base = {
      shiftKey: false,
      isComposing: false,
      useSheet: false,
      isStudentActive: true,
      focusRole: "search" as const,
      atFirstControl: false,
      atLastControl: false,
      hasActiveOption: true,
    };

    expect(resolvePickerKeyIntent({ ...base, key: "Escape", focusRole: "control" })).toBe("close");

    expect(resolvePickerKeyIntent({ ...base, key: "Enter", focusRole: "search" })).toBe(
      "selectActiveOption",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", focusRole: "option" })).toBe(
      "selectActiveOption",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", focusRole: "control" })).toBe(
      "passthrough",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", focusRole: "container" })).toBe(
      "passthrough",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", isComposing: true })).toBe("passthrough");
    expect(resolvePickerKeyIntent({ ...base, key: "Enter", hasActiveOption: false })).toBe(
      "passthrough",
    );

    expect(resolvePickerKeyIntent({ ...base, key: "Tab", atLastControl: false })).toBe(
      "passthrough",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "Tab", atLastControl: true })).toBe(
      "stepRowNext",
    );
    expect(
      resolvePickerKeyIntent({ ...base, key: "Tab", shiftKey: true, atFirstControl: false }),
    ).toBe("passthrough");
    expect(
      resolvePickerKeyIntent({ ...base, key: "Tab", shiftKey: true, atFirstControl: true }),
    ).toBe("stepRowPrev");
    expect(
      resolvePickerKeyIntent({
        ...base,
        key: "Tab",
        shiftKey: true,
        focusRole: "container",
        atFirstControl: false,
      }),
    ).toBe("stepRowPrev");
    expect(
      resolvePickerKeyIntent({ ...base, key: "Tab", useSheet: true, atLastControl: true }),
    ).toBe("passthrough");

    expect(resolvePickerKeyIntent({ ...base, key: "ArrowDown", focusRole: "search" })).toBe(
      "optionNext",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "ArrowUp", focusRole: "option" })).toBe(
      "optionPrev",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "ArrowDown", focusRole: "control" })).toBe(
      "passthrough",
    );
    expect(resolvePickerKeyIntent({ ...base, key: "ArrowDown", isStudentActive: false })).toBe(
      "passthrough",
    );
  });
});
