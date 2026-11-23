/** The student page. */
export const studentHref = (id: number) => `/students/${id}`;

/** The student list with its Group filter and Needs attention filter (each null for none). */
export function studentsHref({ group, attention }: { group: number | null; attention: string | null }) {
  const params = new URLSearchParams();
  if (group !== null) params.set("group", String(group));
  if (attention !== null) params.set("attention", attention);
  const query = params.toString();
  return query ? `/students?${query}` : "/students";
}
