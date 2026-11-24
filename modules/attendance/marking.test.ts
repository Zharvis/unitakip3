import { describe, expect, test } from "vitest";
import { nextMark, progress } from "./marking";

const present = { id: 1, retiredAt: null };
const absent = { id: 2, retiredAt: null };
const late = { id: 7, retiredAt: "2026-01-01T00:00:00Z" };
const excused = { id: 3, retiredAt: null };
// In list order: present, absent, a retired one, excused.
const marks = [present, absent, late, excused];

describe("tap-to-cycle", () => {
  test("steps from unmarked over the active marks in list order, then back to unmarked", () => {
    const seen: (number | null)[] = [];
    let mark: number | null = null;
    for (let i = 0; i < 4; i++) seen.push((mark = nextMark(mark, marks)));
    expect(seen).toEqual([1, 2, 3, null]);
  });

  test("a retired mark steps on to the next active one", () => {
    expect(nextMark(7, marks)).toBe(3);
    expect(nextMark(7, [present, late])).toBeNull();
  });

  test("a mark no longer in the list starts over", () => {
    expect(nextMark(99, marks)).toBe(1);
  });

  test("with no active mark it stays unmarked", () => {
    expect(nextMark(null, [late])).toBeNull();
  });
});

describe("progress", () => {
  test("counts the marked and unmarked students and each mark, in list order", () => {
    const rows = [{ markId: 2 }, { markId: null }, { markId: 1 }, { markId: 2 }, { markId: 7 }];

    expect(progress(rows, marks)).toEqual({
      total: 5,
      marked: 4,
      unmarked: 1,
      perMark: [
        { markId: 1, count: 1 },
        { markId: 2, count: 2 },
        { markId: 7, count: 1 },
      ],
    });
  });

  test("an empty Roll call has nothing marked", () => {
    expect(progress([], marks)).toEqual({ total: 0, marked: 0, unmarked: 0, perMark: [] });
  });
});
