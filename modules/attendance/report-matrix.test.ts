import { describe, expect, it } from "vitest";
import type { WeightedMark } from "./lists";
import { buildReportMatrix, EMPTY_MATRIX } from "./report-matrix";

const present: WeightedMark = { id: 1, key: "present", name: "Present", code: "v", color: "#2f855a", position: 1, retiredAt: null, weight: 100 };
const absent: WeightedMark = { id: 2, key: "absent", name: "Absent", code: "y", color: "#c53030", position: 2, retiredAt: null, weight: 0 };
const excused: WeightedMark = { id: 3, key: "excused", name: "Excused", code: "i", color: "#3182ce", position: 3, retiredAt: null, weight: null };
const late: WeightedMark = { id: 4, key: null, name: "Late", code: "g", color: "#d69e2e", position: 4, retiredAt: null, weight: 75 };
const retiredUsed: WeightedMark = { id: 5, key: null, name: "Trip", code: "t", color: "#805ad5", position: 5, retiredAt: "2026-01-01T00:00:00Z", weight: 50 };
const retiredUnused: WeightedMark = { id: 6, key: null, name: "Old", code: "o", color: "#718096", position: 6, retiredAt: "2026-01-01T00:00:00Z", weight: null };

const allMarks = [present, absent, excused, late, retiredUsed, retiredUnused];

describe("buildReportMatrix", () => {
  it("returns an empty matrix when there are no roll calls or entries", () => {
    expect(buildReportMatrix([], [], allMarks)).toEqual(EMPTY_MATRIX);
    expect(buildReportMatrix([{ id: 10, startedAt: "2026-12-01T06:00:00Z", title: "Morning" }], [], allMarks)).toEqual(
      EMPTY_MATRIX,
    );
  });

  it("groups roll calls by facility-local day (Europe/Berlin), computes weighted column rates, and builds cells", () => {
    const rawRollCalls = [
      // 2026-12-01 in Berlin (CET, UTC+1)
      { id: 101, startedAt: "2026-11-30T23:30:00Z", title: "Vazife" },
      { id: 102, startedAt: "2026-12-01T06:00:00Z", title: "Sabah" },
      // 2026-12-02 in Berlin
      { id: 103, startedAt: "2026-12-02T06:00:00Z", title: "Sabah" },
    ];
    const rawEntries = [
      // RC 101: Ada present (100), Ben late (75), Cem excused (not counted) -> (100 + 75) / 2 = 87.5
      { rollCallId: 101, studentId: 1, markId: present.id },
      { rollCallId: 101, studentId: 2, markId: late.id },
      { rollCallId: 101, studentId: 3, markId: excused.id },
      // RC 102: Ada unmarked (null), Ben excused (not counted) -> rate null
      { rollCallId: 102, studentId: 1, markId: null },
      { rollCallId: 102, studentId: 2, markId: excused.id },
      // RC 103: Ada retiredUsed (50), Ben absent (0) -> (50 + 0) / 2 = 25
      { rollCallId: 103, studentId: 1, markId: retiredUsed.id },
      { rollCallId: 103, studentId: 2, markId: absent.id },
    ];

    const matrix = buildReportMatrix(rawRollCalls, rawEntries, allMarks);

    expect(matrix.days.map((d) => ({ day: d.day, ids: d.rollCalls.map((rc) => rc.id) }))).toEqual([
      { day: "2026-12-01", ids: [101, 102] },
      { day: "2026-12-02", ids: [103] },
    ]);
    expect(matrix.rollCalls.map((rc) => ({ id: rc.id, rate: rc.rate }))).toEqual([
      { id: 101, rate: 87.5 },
      { id: 102, rate: null },
      { id: 103, rate: 25 },
    ]);
    expect(matrix.cells).toEqual({
      1: { 101: present.id, 102: null, 103: retiredUsed.id },
      2: { 101: late.id, 102: excused.id, 103: absent.id },
      3: { 101: excused.id },
    });
    // Legend includes active marks + used retired mark, excluding unused retired mark.
    expect(matrix.marks.map((m) => m.id)).toEqual([present.id, absent.id, excused.id, late.id, retiredUsed.id]);
  });

  it("drops roll calls that have zero shown students when filtered", () => {
    const rawRollCalls = [
      { id: 10, startedAt: "2026-12-01T06:00:00Z", title: "Group A" },
      { id: 11, startedAt: "2026-12-01T07:00:00Z", title: "Group B" },
    ];
    const rawEntries = [
      { rollCallId: 10, studentId: 1, markId: present.id },
      { rollCallId: 11, studentId: 2, markId: absent.id },
    ];

    const matrix = buildReportMatrix(rawRollCalls, rawEntries, allMarks, new Set([1]));

    expect(matrix.rollCalls.map((rc) => rc.id)).toEqual([10]);
    expect(matrix.days).toHaveLength(1);
    expect(matrix.cells).toEqual({ 1: { 10: present.id } });
  });
});
