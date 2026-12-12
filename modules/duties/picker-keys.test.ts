import { describe, expect, test } from "vitest";
import {
  resolvePickerTabStep,
  selectSingleDuty,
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

  test("stepRowIndex advances down/up visible rows and returns null at boundaries", () => {
    expect(stepRowIndex(0, 3, 1)).toBe(1);
    expect(stepRowIndex(2, 3, 1)).toBeNull();
    expect(stepRowIndex(1, 3, -1)).toBe(0);
    expect(stepRowIndex(0, 3, -1)).toBeNull();
    expect(stepRowIndex(0, 0, 1)).toBeNull();
  });

  test.each<[string, { shiftKey: boolean; atFirstControl: boolean; atLastControl: boolean }, 1 | -1 | null]>([
    ["Tab between controls", { shiftKey: false, atFirstControl: true, atLastControl: false }, null],
    ["Tab on the last control", { shiftKey: false, atFirstControl: false, atLastControl: true }, 1],
    ["Shift+Tab between controls", { shiftKey: true, atFirstControl: false, atLastControl: true }, null],
    ["Shift+Tab on the first control", { shiftKey: true, atFirstControl: true, atLastControl: false }, -1],
    ["Tab with a single control", { shiftKey: false, atFirstControl: true, atLastControl: true }, 1],
    ["Shift+Tab with a single control", { shiftKey: true, atFirstControl: true, atLastControl: true }, -1],
  ])("resolvePickerTabStep: %s", (_, input, step) => {
    expect(resolvePickerTabStep(input)).toBe(step);
  });
});
