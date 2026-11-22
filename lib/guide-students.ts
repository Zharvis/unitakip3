/** One Group in the guide's Students section with its students; `group` is null for those with none. */
export type GuideStudentSection<S, G> = { group: G | null; students: S[] };

/**
 * Splits the guide's students by their Group (a student has at most one; Clubs don't count here):
 * Groups A–Z, then the students with no Group, each section's students A–Z, all by `compare`.
 */
export function guideStudentSections<S extends { name: string; groupId: number | null }, G extends { id: number; name: string }>(
  students: readonly S[],
  groups: readonly G[],
  compare: (a: string, b: string) => number,
): GuideStudentSection<S, G>[] {
  const of = (id: number | null) =>
    students.filter((s) => s.groupId === id).sort((a, b) => compare(a.name, b.name));
  return [
    ...[...groups].sort((a, b) => compare(a.name, b.name)).map((group) => ({ group, students: of(group.id) })),
    { group: null, students: of(null) },
  ].filter((s) => s.students.length > 0);
}
