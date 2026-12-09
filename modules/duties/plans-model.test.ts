import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import {
  DUTY_PLAN_TITLE_MAX,
  formatRoundTitle,
  isFairnessWindow,
  assignableCopy,
  parseChangedStudents,
  pastRoundPublishedAt,
  validatePlanTitle,
  type DutyPlanMeta,
} from "./plans-model";

const planMeta = (
  id: number,
  status: DutyPlanMeta["status"] = "archived",
  title: string | null = null,
  publishedAt: string | null = "2026-10-01T10:00:00Z",
): DutyPlanMeta => ({
  id,
  status,
  title,
  publishedAt,
  publishedBy: null,
  publishedByName: null,
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt: "2026-10-01T10:00:00Z",
});

describe("validatePlanTitle", () => {
  it("normalises blank/missing input to null and trims valid titles", () => {
    expect(validatePlanTitle(null)).toBeNull();
    expect(validatePlanTitle(undefined)).toBeNull();
    expect(validatePlanTitle("   \t\r\n  ")).toBeNull();
    expect(validatePlanTitle("  Autumn Rotation  ")).toBe("Autumn Rotation");
    expect(validatePlanTitle("a".repeat(DUTY_PLAN_TITLE_MAX))).toHaveLength(DUTY_PLAN_TITLE_MAX);
  });

  it("rejects titles longer than 120 characters with a UserError", () => {
    try {
      validatePlanTitle("a".repeat(DUTY_PLAN_TITLE_MAX + 1));
      expect.fail("expected UserError");
    } catch (err) {
      expect(err).toBeInstanceOf(UserError);
      expect((err as UserError).key).toBe("duties.errors.planTitleTooLong");
      expect((err as UserError).values).toEqual({ max: DUTY_PLAN_TITLE_MAX });
    }
  });
});

describe("formatRoundTitle", () => {
  const formatDate = (iso: string) => iso.slice(0, 10);

  it("formats titled rounds, untitled dated rounds, and undated rounds", () => {
    expect(formatRoundTitle(planMeta(1, "active", "Spring"), 4, formatDate)).toBe("Spring (#4)");
    expect(formatRoundTitle(planMeta(2, "active", "  "), 4, formatDate)).toBe("#4 · 2026-10-01");
    expect(formatRoundTitle(planMeta(3, "active", null, null), 4, formatDate)).toBe("#4");
    expect(formatRoundTitle(planMeta(4, "active", "R"), 12, formatDate, (n) => `N${n}`)).toBe(
      "R (#N12)",
    );
  });
});

describe("isFairnessWindow", () => {
  it("accepts only last10, last20, and all", () => {
    expect(isFairnessWindow("last10")).toBe(true);
    expect(isFairnessWindow("last20")).toBe(true);
    expect(isFairnessWindow("all")).toBe(true);
    expect(isFairnessWindow("recent")).toBe(false);
    expect(isFairnessWindow(null)).toBe(false);
  });
});

describe("parseChangedStudents", () => {
  it("maps the database's changed_students payload to ChangedStudent rows", () => {
    expect(
      parseChangedStudents([
        {
          student_id: "7",
          duty_type_ids: ["3", 1],
          duty_names: ["Kitchen", "Tea"],
          previous_duty_type_ids: [2],
          previous_duty_names: ["Hallway"],
          added_duty_type_ids: [3, 1],
        },
        { student_id: 9, duty_type_ids: [], duty_names: [] },
      ]),
    ).toEqual([
      {
        studentId: 7,
        dutyTypeIds: [3, 1],
        dutyNames: ["Kitchen", "Tea"],
        previousDutyTypeIds: [2],
        previousDutyNames: ["Hallway"],
      },
      { studentId: 9, dutyTypeIds: [], dutyNames: [], previousDutyTypeIds: [], previousDutyNames: [] },
    ]);
    expect(parseChangedStudents(null)).toEqual([]);
  });
});

describe("assignableCopy", () => {
  const student = (id: number, isActive = true) => ({ id, firstName: "S", lastName: String(id), isActive, groupIds: [] });
  const dutyType = (id: number, retiredAt: string | null = null) => ({
    id,
    name: `D${id}`,
    code: `D${id}`,
    description: null,
    areaId: 1,
    areaName: "Area",
    areaPosition: 0,
    position: id,
    retiredAt,
  });

  it("keeps only assignments of known active Students to known active Duty types", () => {
    expect(
      assignableCopy(
        [
          { studentId: 1, dutyTypeId: 10 },
          { studentId: 1, dutyTypeId: 11 },
          { studentId: 2, dutyTypeId: 10 },
          { studentId: 3, dutyTypeId: 10 },
          { studentId: 1, dutyTypeId: 12 },
        ],
        [student(1), student(2, false)],
        [dutyType(10), dutyType(11, "2026-01-01T00:00:00Z")],
      ),
    ).toEqual([{ studentId: 1, dutyTypeId: 10 }]);
  });
});

describe("pastRoundPublishedAt", () => {
  it.each([
    { day: "2026-01-15", time: undefined, iso: "2026-01-15T11:00:00.000Z" },
    { day: "2026-07-15", time: undefined, iso: "2026-07-15T10:00:00.000Z" },
    { day: "2026-07-15", time: "07:30", iso: "2026-07-15T05:30:00.000Z" },
  ])("$day $time in facility time is $iso", ({ day, time, iso }) => {
    expect(pastRoundPublishedAt(day, time)).toBe(iso);
  });
});
