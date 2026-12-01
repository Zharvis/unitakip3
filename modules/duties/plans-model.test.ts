// Pure unit tests for Duty plan validation, By Duty / By Student grouping, filtering, and publish preview.
import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import type { DutyType } from "./duty-types-validation";
import {
  DUTY_PLAN_TITLE_MAX,
  filterStudentRows,
  groupArchivedByDuty,
  groupArchivedByStudent,
  groupByDuty,
  groupByStudent,
  summarizeArchivedPlan,
  summarizeDraftPublish,
  validatePlanTitle,
  type DutyPlanMeta,
  type DutyPlanStudent,
} from "./plans-model";

const type = (
  id: number,
  name: string,
  position: number,
  retiredAt: string | null = null,
  code = `D${id}`,
): DutyType => ({
  id,
  name,
  code,
  description: null,
  areaId: 1,
  areaName: "General",
  areaPosition: 0,
  position,
  retiredAt,
});

const student = (
  id: number,
  firstName: string,
  lastName: string,
  opts: { isActive?: boolean; groupIds?: number[] } = {},
): DutyPlanStudent => ({
  id,
  firstName,
  lastName,
  isActive: opts.isActive ?? true,
  groupIds: opts.groupIds ?? [],
});

const byName = (a: DutyPlanStudent, b: DutyPlanStudent) =>
  `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, "en");

describe("validatePlanTitle", () => {
  it("returns null for null, undefined, or whitespace-only titles", () => {
    expect(validatePlanTitle(null)).toBeNull();
    expect(validatePlanTitle(undefined)).toBeNull();
    expect(validatePlanTitle("")).toBeNull();
    expect(validatePlanTitle("   \t\r\n  ")).toBeNull();
  });

  it("trims surrounding whitespace and accepts up to 120 characters", () => {
    expect(validatePlanTitle("  December 2026  ")).toBe("December 2026");
    const exact = "a".repeat(DUTY_PLAN_TITLE_MAX);
    expect(validatePlanTitle(`  ${exact}  `)).toBe(exact);
  });

  it("rejects titles over 120 trimmed characters", () => {
    let thrown: unknown;
    try {
      validatePlanTitle("a".repeat(DUTY_PLAN_TITLE_MAX + 1));
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(UserError);
    expect((thrown as UserError).key).toBe("duties.errors.planTitleTooLong");
    expect((thrown as UserError).values).toEqual({ max: DUTY_PLAN_TITLE_MAX });
  });
});

describe("groupByDuty", () => {
  it("lists only active Duty types in order, flags unassigned and inactive assignees", () => {
    const kitchen = type(1, "Kitchen", 1);
    const tea = type(2, "Tea", 2);
    const retired = type(3, "Retired", 3, "2026-01-01T00:00:00Z");

    const ada = student(10, "Ada", "Alpha");
    const ben = student(11, "Ben", "Beta", { isActive: false });
    const studentsById = new Map([
      [ada.id, ada],
      [ben.id, ben],
    ]);

    const rows = groupByDuty(
      [kitchen, tea, retired],
      [
        { dutyTypeId: kitchen.id, studentId: ben.id },
        { dutyTypeId: kitchen.id, studentId: ada.id },
        { dutyTypeId: tea.id, studentId: ben.id },
      ],
      studentsById,
      byName,
    );

    expect(rows.map((r) => r.dutyType.id)).toEqual([1, 2]);
    // Kitchen has Ada (active) and Ben (inactive) -> covered, 1 active, 1 inactive.
    expect(rows[0].assignees.map((s) => s.id)).toEqual([ada.id, ben.id]);
    expect(rows[0].activeAssigneeCount).toBe(1);
    expect(rows[0].inactiveAssigneeCount).toBe(1);
    expect(rows[0].isUnassigned).toBe(false);

    // Tea only has inactive Ben -> zero active assignees -> flagged unassigned AND has inactive assignee.
    expect(rows[1].assignees.map((s) => s.id)).toEqual([ben.id]);
    expect(rows[1].activeAssigneeCount).toBe(0);
    expect(rows[1].inactiveAssigneeCount).toBe(1);
    expect(rows[1].isUnassigned).toBe(true);
  });
});

describe("groupByStudent and filterStudentRows", () => {
  const kitchen = type(1, "Kitchen", 1);
  const tea = type(2, "Tea", 2);
  const ada = student(10, "Ada", "Alpha", { groupIds: [100] });
  const ben = student(11, "Ben", "Beta", { groupIds: [100, 200] });
  const cy = student(12, "Cy", "Gamma", { groupIds: [200] });

  const rows = groupByStudent(
    [cy, ada, ben],
    [kitchen, tea],
    [
      { dutyTypeId: tea.id, studentId: ada.id },
      { dutyTypeId: kitchen.id, studentId: ada.id },
      { dutyTypeId: tea.id, studentId: ben.id },
    ],
    byName,
  );

  it("sorts active students by localized sort comparator and orders each student's duties canonically", () => {
    expect(rows.map((r) => r.student.id)).toEqual([ada.id, ben.id, cy.id]);
    expect(rows[0].duties.map((d) => d.id)).toEqual([kitchen.id, tea.id]);
    expect(rows[0].dutyCount).toBe(2);
    expect(rows[2].duties).toEqual([]);
    expect(rows[2].dutyCount).toBe(0);
  });

  it("filters by Group/Club, name search, and unassigned-only toggle", () => {
    const fullName = (s: DutyPlanStudent) => `${s.firstName} ${s.lastName}`;

    expect(
      filterStudentRows(rows, { groupId: 100, search: "", unassignedOnly: false }, fullName, "en").map(
        (r) => r.student.id,
      ),
    ).toEqual([ada.id, ben.id]);

    expect(
      filterStudentRows(rows, { groupId: null, search: "  beta ", unassignedOnly: false }, fullName, "en").map(
        (r) => r.student.id,
      ),
    ).toEqual([ben.id]);

    expect(
      filterStudentRows(rows, { groupId: null, search: "", unassignedOnly: true }, fullName, "en").map(
        (r) => r.student.id,
      ),
    ).toEqual([cy.id]);

    expect(
      filterStudentRows(rows, { groupId: 200, search: "", unassignedOnly: true }, fullName, "en").map(
        (r) => r.student.id,
      ),
    ).toEqual([cy.id]);
  });
});

describe("summarizeDraftPublish", () => {
  const kitchen = type(1, "Kitchen", 1);
  const tea = type(2, "Tea", 2);
  const hallway = type(3, "Hallway", 3);

  const ada = student(10, "Ada", "Alpha");
  const ben = student(11, "Ben", "Beta");
  const cy = student(12, "Cy", "Gamma");
  const dana = student(13, "Dana", "Delta", { isActive: false });
  const studentsById = new Map([
    [ada.id, ada],
    [ben.id, ben],
    [cy.id, cy],
    [dana.id, dana],
  ]);

  it("counts updated vs cleared active students, detects unassigned duties, and ignores unchanged students", () => {
    const summary = summarizeDraftPublish({
      dutyTypes: [kitchen, tea, hallway],
      activeAssignments: [
        { dutyTypeId: kitchen.id, studentId: ada.id },
        { dutyTypeId: tea.id, studentId: ben.id },
      ],
      draftAssignments: [
        // Ada unchanged (still Kitchen only).
        { dutyTypeId: kitchen.id, studentId: ada.id },
        // Ben cleared (was Tea, now none).
        // Cy newly assigned to Tea.
        { dutyTypeId: tea.id, studentId: cy.id },
        // Hallway left unassigned.
      ],
      studentsById,
    });

    expect(summary.canPublish).toBe(true);
    expect(summary.inactiveAssignments).toEqual([]);
    expect(summary.updatedStudentCount).toBe(1);
    expect(summary.clearedStudentCount).toBe(1);
    expect(summary.changedStudentCount).toBe(2);
    expect(summary.unassignedDutyTypes.map((d) => d.id)).toEqual([hallway.id]);
  });

  it("blocks publish when any draft assignment references an inactive student", () => {
    const summary = summarizeDraftPublish({
      dutyTypes: [kitchen],
      activeAssignments: [],
      draftAssignments: [{ dutyTypeId: kitchen.id, studentId: dana.id }],
      studentsById,
    });

    expect(summary.canPublish).toBe(false);
    expect(summary.inactiveAssignments).toEqual([{ dutyType: kitchen, student: dana }]);
  });
});

describe("archived plan grouping and summary", () => {
  const kitchen = type(1, "Kitchen", 1);
  const retiredTea = type(2, "Tea", 2, "2026-06-01T12:00:00Z");
  const unusedHallway = type(3, "Hallway", 3);

  const ada = student(10, "Ada", "Alpha", { groupIds: [100] });
  const ben = student(11, "Ben", "Beta", { isActive: false, groupIds: [200] });
  const cy = student(12, "Cy", "Gamma", { groupIds: [100] });
  const studentsById = new Map([
    [ada.id, ada],
    [ben.id, ben],
    [cy.id, cy],
  ]);

  const assignments = [
    { dutyTypeId: retiredTea.id, studentId: ben.id },
    { dutyTypeId: retiredTea.id, studentId: ada.id },
    { dutyTypeId: kitchen.id, studentId: ada.id },
  ];

  it("groupArchivedByDuty keeps retired Duty types with assignments, omits unused types, and preserves inactive students", () => {
    const rows = groupArchivedByDuty([kitchen, retiredTea, unusedHallway], assignments, studentsById, byName);

    expect(rows.map((r) => r.dutyType.id)).toEqual([kitchen.id, retiredTea.id]);
    expect(rows[0].assignees.map((s) => s.id)).toEqual([ada.id]);
    expect(rows[0].activeAssigneeCount).toBe(1);
    expect(rows[0].inactiveAssigneeCount).toBe(0);

    // Retired Tea keeps both active Ada and now-inactive Ben in sorted order.
    expect(rows[1].dutyType.retiredAt).toBe("2026-06-01T12:00:00Z");
    expect(rows[1].assignees.map((s) => s.id)).toEqual([ada.id, ben.id]);
    expect(rows[1].activeAssigneeCount).toBe(1);
    expect(rows[1].inactiveAssigneeCount).toBe(1);
  });

  it("groupArchivedByStudent keeps assigned active and inactive students, preserves retired duties, and works with filterStudentRows", () => {
    const rows = groupArchivedByStudent([kitchen, retiredTea, unusedHallway], assignments, studentsById, byName);

    // Cy had no assignments in the archived plan and is omitted; inactive Ben is preserved.
    expect(rows.map((r) => r.student.id)).toEqual([ada.id, ben.id]);
    expect(rows[0].duties.map((d) => d.id)).toEqual([kitchen.id, retiredTea.id]);
    expect(rows[0].dutyCount).toBe(2);
    expect(rows[1].student.isActive).toBe(false);
    expect(rows[1].duties.map((d) => d.id)).toEqual([retiredTea.id]);
    expect(rows[1].dutyCount).toBe(1);

    const fullName = (s: DutyPlanStudent) => `${s.firstName} ${s.lastName}`;
    expect(
      filterStudentRows(rows, { groupId: 200, search: "", unassignedOnly: false }, fullName, "en").map(
        (r) => r.student.id,
      ),
    ).toEqual([ben.id]);
    expect(
      filterStudentRows(rows, { groupId: null, search: "alpha", unassignedOnly: false }, fullName, "en").map(
        (r) => r.student.id,
      ),
    ).toEqual([ada.id]);
  });

  it("summarizeArchivedPlan counts distinct covered Duty types and total vs currently active assigned Students", () => {
    const meta: DutyPlanMeta = {
      id: 42,
      status: "archived",
      title: "Spring 2026",
      publishedAt: "2026-03-01T08:00:00Z",
      publishedBy: "u1",
      publishedByName: "Staff One",
      createdAt: "2026-03-01T07:00:00Z",
      updatedAt: "2026-03-01T08:00:00Z",
    };

    const summary = summarizeArchivedPlan(meta, assignments, new Set([ada.id, cy.id]));
    expect(summary).toEqual({
      plan: meta,
      coveredDutyTypeCount: 2,
      assignedStudentCount: 2,
      assignedActiveStudentCount: 1,
    });
  });
});
