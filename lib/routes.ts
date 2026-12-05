import { STUDENT_TAB_PARAM } from "@/lib/student-tabs";

/** The Student page, on `tab` when given (a Module's id, or Overview), else on its default tab. */
export function studentHref(id: number, { tab }: { tab?: string } = {}) {
  const path = `/students/${id}`;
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
