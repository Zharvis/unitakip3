import { groupSections, type GroupSection } from "@/lib/group-sections";
import type { GroupKind } from "@/lib/group-kind";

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
};

/**
 * Splits the Students list's rows into Group sections (Groups A–Z, then no Group; Clubs ignored,
 * delegated to `lib/group-sections.ts`), active Students before inactive ones inside each section,
 * each A–Z.
 */
export function sectionStudentRows<
  S extends StudentLike,
  G extends { id: number; name: string; kind: GroupKind },
>(students: readonly S[], groups: readonly G[], compare: (a: string, b: string) => number): GroupSection<S, G>[] {
  const realGroups = groups.filter((g) => g.kind === "group");
  const tagged = students.map((row) => ({
    row,
    name: row.name,
    groupId: row.groups.find((g) => g.kind === "group")?.id ?? null,
  }));

  return groupSections(tagged, realGroups, compare).map(({ group, students: items }) => ({
    group,
    students: items.map((item) => item.row).toSorted((a, b) => Number(b.is_active) - Number(a.is_active)),
  }));
}
