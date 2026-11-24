import { expect, test } from "vitest";
import { keptSelection } from "./selection";

const students = (...ids: number[]) => ids.map((id) => ({ id }));

test("a refreshed list keeps the ticks of students still on it", () => {
  expect([...keptSelection(new Set([1, 3]), students(1, 2, 3, 4))]).toEqual([1, 3]);
});

test("a student no longer on the list (added by a colleague, or deactivated) drops out of the selection", () => {
  expect([...keptSelection(new Set([1, 3]), students(1, 2))]).toEqual([1]);
});

test("a student new on the list starts unticked", () => {
  expect([...keptSelection(new Set([1]), students(1, 5))]).toEqual([1]);
});
