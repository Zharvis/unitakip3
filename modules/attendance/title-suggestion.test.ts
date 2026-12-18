import { describe, expect, test } from "vitest";
import { suggestTitle } from "./title-suggestion";

// Usual times as the database returns them (HH:MM:SS); `now` in facility time (Europe/Berlin, CET in
// January: UTC+1).
const titles = [
  { id: 1, usualTime: "07:30:00", retiredAt: null },
  { id: 2, usualTime: "16:00:00", retiredAt: null },
  { id: 3, usualTime: "20:00:00", retiredAt: null },
  { id: 4, usualTime: "23:30:00", retiredAt: null },
  { id: 5, usualTime: null, retiredAt: null },
];
const at = (local: string) => new Date(`2027-01-15T${local}:00+01:00`);

describe("suggestTitle", () => {
  test.each([
    ["at its usual time", "07:30", 1],
    ["the nearest usual time wins", "18:30", 3],
    ["90 minutes away still counts", "17:30", 2],
    ["more than 90 minutes away from every title", "12:00", null],
    ["across midnight, after", "00:45", 4],
    ["the nearer of two, not the earlier", "22:10", 4],
  ])("%s (%s)", (_name, now, expected) => {
    expect(suggestTitle(titles, at(now))).toBe(expected);
  });

  test("a tie goes to the title first in list order", () => {
    const tied = [
      { id: 7, usualTime: "10:00:00", retiredAt: null },
      { id: 8, usualTime: "11:00:00", retiredAt: null },
    ];
    expect(suggestTitle(tied, at("10:30"))).toBe(7);
  });

  test("retired titles and titles without a usual time are never suggested", () => {
    const list = [
      { id: 1, usualTime: "07:30:00", retiredAt: "2027-01-01T00:00:00Z" },
      { id: 2, usualTime: null, retiredAt: null },
    ];
    expect(suggestTitle(list, at("07:30"))).toBeNull();
  });
});
