/** One Group with its students; `group` is null for the students with none. */
export type GroupSection<S, G> = { group: G | null; students: S[] };

/**
 * Splits students by their Group (a student has at most one; Clubs don't count here): Groups A–Z,
 * then the students with no Group, each section's students A–Z, all by `compare`. A Group with no
 * students is left out. Used by the guide's Students list, the board's rooms and Roll calls.
 */
export function groupSections<S extends { name: string; groupId: number | null }, G extends { id: number; name: string }>(
  students: readonly S[],
  groups: readonly G[],
  compare: (a: string, b: string) => number,
): GroupSection<S, G>[] {
  const of = (id: number | null) =>
    students.filter((s) => s.groupId === id).sort((a, b) => compare(a.name, b.name));
  return [
    ...[...groups].sort((a, b) => compare(a.name, b.name)).map((group) => ({ group, students: of(group.id) })),
    { group: null, students: of(null) },
  ].filter((s) => s.students.length > 0);
}
