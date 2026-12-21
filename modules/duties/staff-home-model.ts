// The Duty plan in brief on staff Home: the active Duty plan's active Duty types grouped by Duty area,
// each with its name and Students. Pure, so it is tested without a database or a DOM.
import { groupByDutyArea } from "./duty-order";
import type { DutyType } from "./duty-types-validation";
import type { DutyAssignment, DutyPlanStudent } from "./plans-model";

export type BriefStudent = { id: number; name: string; isActive: boolean };
export type BriefDuty = { dutyTypeId: number; name: string; students: BriefStudent[] };
/** `areaId` and `areaName` are null for the final group of Reps. */
export type BriefArea = { areaId: number | null; areaName: string | null; duties: BriefDuty[] };

export function dutyPlanBrief({
  dutyTypes,
  assignments,
  students,
  fullName,
  compare,
}: {
  dutyTypes: readonly DutyType[];
  assignments: readonly DutyAssignment[];
  students: readonly DutyPlanStudent[];
  fullName: (student: DutyPlanStudent) => string;
  compare: (a: string, b: string) => number;
}): BriefArea[] {
  const byId = new Map(students.map((s) => [s.id, s]));
  const { groups } = groupByDutyArea(
    dutyTypes.filter((d) => d.retiredAt === null),
    (d) => d,
  );
  return groups.map((group) => ({
    areaId: group.areaId,
    areaName: group.areaName,
    duties: group.items.map((d) => ({
      dutyTypeId: d.id,
      name: d.name,
      students: assignments
        .filter((a) => a.dutyTypeId === d.id)
        .flatMap((a) => {
          const s = byId.get(a.studentId);
          return s ? [{ id: s.id, name: fullName(s), isActive: s.isActive }] : [];
        })
        .toSorted((a, b) => compare(a.name, b.name)),
    })),
  }));
}
