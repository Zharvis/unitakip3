import { describe, expect, test } from "vitest";
import { joinCells } from "./rate-cells";

describe("joinCells", () => {
  const rc = (id: number, startedAt: string) => ({ id, publicId: `rc${id}`, startedAt, title: null });
  const cell = (rollCallId: number, studentId: number, markId: number | null = 1) => ({ studentId, rollCallId, markId });

  test.each([
    {
      name: "dates each Cell by its Roll call and lists the Roll calls oldest first, ties by id",
      saved: [rc(3, "2026-06-02T08:00:00Z"), rc(1, "2026-06-02T09:00:00Z"), rc(2, "2026-06-02T08:00:00Z")],
      cells: [cell(1, 10), cell(3, 10, null), cell(2, 11)],
      rollCalls: [2, 3, 1],
      dated: [
        { ...cell(1, 10), startedAt: "2026-06-02T09:00:00Z" },
        { ...cell(3, 10, null), startedAt: "2026-06-02T08:00:00Z" },
        { ...cell(2, 11), startedAt: "2026-06-02T08:00:00Z" },
      ],
    },
    {
      name: "leaves out Roll calls without Cells and Cells of Roll calls it wasn't given",
      saved: [rc(1, "2026-06-02T09:00:00Z"), rc(2, "2026-06-02T10:00:00Z")],
      cells: [cell(1, 10), cell(9, 10)],
      rollCalls: [1],
      dated: [{ ...cell(1, 10), startedAt: "2026-06-02T09:00:00Z" }],
    },
  ])("$name", ({ saved, cells, rollCalls, dated }) => {
    const joined = joinCells(saved, cells);
    expect(joined.rollCalls.map((r) => r.id)).toEqual(rollCalls);
    expect(joined.cells).toEqual(dated);
  });
});
