import { describe, expect, it } from "vitest";
import type { DutyPlanMeta } from "./plans-model";
import { summarizeArchivedPlan } from "./plans";

const planMeta = (id: number, status: DutyPlanMeta["status"], title: string | null): DutyPlanMeta => ({
  id,
  status,
  title,
  publishedAt: "2026-10-01T10:00:00Z",
  publishedBy: null,
  publishedByName: null,
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt: "2026-10-01T10:00:00Z",
});

describe("summarizeArchivedPlan", () => {
  it("counts distinct covered Duty types and total vs currently active Students", () => {
    const plan = planMeta(5, "archived", "Round 1");
    const summary = summarizeArchivedPlan(
      plan,
      3,
      [
        { dutyTypeId: 1, studentId: 10 },
        { dutyTypeId: 2, studentId: 10 },
        { dutyTypeId: 1, studentId: 20 },
      ],
      new Set([10]),
    );

    expect(summary).toEqual({
      plan,
      roundNumber: 3,
      coveredDutyTypeCount: 2,
      assignedStudentCount: 2,
      assignedActiveStudentCount: 1,
    });
  });
});
