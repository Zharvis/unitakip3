import { groupSections, type GroupSection } from "@/lib/group-sections";
import type { GroupKind } from "@/lib/group-kind";

/** By when the Uni plan last changed, oldest first ("asc") or newest first; null: by name. */
export type StudentSort = "asc" | "desc" | null;

export type StudentSectionGroup = {
  id: number;
  name: string;
  color: string | null;
  kind: GroupKind;
};

type StudentLike = {
  name: string;
  is_active: boolean;
  groups: readonly { id: number; kind: GroupKind }[];
  uniPlanChangedAt: string | null;
};

/**
 * Splits Students page rows into Group sections (Groups A–Z, then no Group; Clubs ignored,
 * delegated to `lib/group-sections.ts`) and applies the chosen sort inside each section.
 */
export function sectionStudentRows<
  S extends StudentLike,
  G extends { id: number; name: string; kind: GroupKind },
>(
  students: readonly S[],
  groups: readonly G[],
  sort: StudentSort,
  compare: (a: string, b: string) => number,
): GroupSection<S, G>[] {
  const realGroups = groups.filter((g) => g.kind === "group");
  const tagged = students.map((row) => ({
    row,
    name: row.name,
    groupId: row.groups.find((g) => g.kind === "group")?.id ?? null,
  }));

  const at = (r: StudentLike) => (r.uniPlanChangedAt === null ? -Infinity : Date.parse(r.uniPlanChangedAt));
  const sign = sort === "asc" ? 1 : sort === "desc" ? -1 : 0;

  return groupSections(tagged, realGroups, compare).map(({ group, students: items }) => {
    const activeFirst = items
      .map((item) => item.row)
      .toSorted((a, b) => Number(b.is_active) - Number(a.is_active));
    if (sign === 0) return { group, students: activeFirst };
    return {
      group,
      students: activeFirst.toSorted((a, b) => {
        const d = at(a) - at(b);
        return d === 0 || Number.isNaN(d) ? 0 : sign * Math.sign(d);
      }),
    };
  });
}
