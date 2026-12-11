import { STUDENT_TAB_PARAM } from "@/lib/roster";

/** The Student page, on `tab` when given (a Module's id, or Overview), else on its default tab. */
export function studentHref(publicId: string, { tab }: { tab?: string } = {}) {
  const path = `/students/${publicId}`;
  return tab === undefined ? path : `${path}?${new URLSearchParams({ [STUDENT_TAB_PARAM]: tab })}`;
}

/** The student list with its Group filter and Needs attention filter (each null for none). */
export function studentsHref({ group, attention }: { group: number | null; attention: string | null }) {
  const params = new URLSearchParams();
  if (group !== null) params.set("group", String(group));
  if (attention !== null) params.set("attention", attention);
  const query = params.toString();
  return query ? `/students?${query}` : "/students";
}
