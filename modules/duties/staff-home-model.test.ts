import { describe, expect, test } from "vitest";
import type { DutyType } from "./duty-types-validation";
import { dutyPlanBrief } from "./staff-home-model";

const type = (id: number, over: Partial<DutyType>): DutyType => ({
  id,
  name: `Duty ${id}`,
  code: `D${id}`,
  description: null,
  areaId: 1,
  areaName: "Kitchen",
  areaPosition: 1,
  position: id,
  retiredAt: null,
  ...over,
});
const student = (id: number, firstName: string, isActive = true) => ({
  id,
  firstName,
  lastName: "X",
  isActive,
  groupIds: [],
});
const name = (s: { firstName: string }) => s.firstName;
const compare = (a: string, b: string) => a.localeCompare(b);

describe("dutyPlanBrief", () => {
  test("groups active Duty types by area in canonical order with sorted, flagged students", () => {
    const brief = dutyPlanBrief({
      dutyTypes: [
        type(2, { areaId: 2, areaName: "Hall", areaPosition: 2 }),
        type(1, { code: "KIT", name: "Dishes" }),
        type(3, { retiredAt: "2026-01-01" }),
      ],
      assignments: [
        { dutyTypeId: 1, studentId: 20 },
        { dutyTypeId: 1, studentId: 10 },
        { dutyTypeId: 1, studentId: 30 },
        { dutyTypeId: 3, studentId: 10 },
      ],
      students: [student(10, "Zed"), student(20, "Ada"), student(30, "Moe", false)],
      fullName: name,
      compare,
    });
    expect(brief).toEqual([
      {
        areaId: 1,
        areaName: "Kitchen",
        duties: [
          {
            dutyTypeId: 1,
            code: "KIT",
            name: "Dishes",
            students: [
              { id: 20, name: "Ada", isActive: true },
              { id: 30, name: "Moe", isActive: false },
              { id: 10, name: "Zed", isActive: true },
            ],
          },
        ],
      },
      { areaId: 2, areaName: "Hall", duties: [{ dutyTypeId: 2, code: "D2", name: "Duty 2", students: [] }] },
    ]);
  });
});
