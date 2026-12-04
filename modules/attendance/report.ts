// The attendance report (spec #102): per student, their count per mark, their unmarked count and
// how many Roll calls they were in, over the saved Roll calls of a period, computed on read.
//
//   import * as report from "@/modules/attendance/report";
//   const rows = await report.read(supabase, { period: { from: "2026-11-01", to: "2026-11-30" }, titleId, groupId });
//
// Takes the caller's Supabase client and does no role checks: RLS shows staff every row and
// anyone else none. Ids may come straight from the URL: they are checked here.
import "server-only";
import { check, idArg } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { periodBounds, type Period } from "./report-period";
import { countsByMark } from "./roll-calls";

/** One student's row. `counts` maps a mark id to how often they got it (only marks they got). */
export type ReportRow = {
  studentId: number;
  firstName: string;
  lastName: string;
  isActive: boolean;
  /** The student's current Group (Clubs don't count); null for none. */
  groupId: number | null;
  rollCalls: number;
  unmarked: number;
  counts: Record<number, number>;
};

export type Filters = {
  period: Period;
  /** Only Roll calls under this title. */
  titleId?: number | null;
  /** Only the students who are this Group's or Club's Members now. */
  groupId?: number | null;
};

/**
 * The report's rows, one per student who was in at least one saved Roll call started in the
 * period (and under the title, and a Member of the Group or Club, when given), in no particular
 * order: the page sorts them by name. Inactive Students are included.
 */
export async function read(supabase: Supabase, { period, titleId = null, groupId = null }: Filters): Promise<ReportRow[]> {
  const { from, until } = periodBounds(period);
  const { data } = check(
    await supabase.rpc("attendance_report", {
      p_from: from.toISOString(),
      p_until: until.toISOString(),
      ...(titleId === null ? {} : { p_title_id: idArg(titleId) }),
      ...(groupId === null ? {} : { p_group_id: idArg(groupId) }),
    }),
  );
  if (data.length === 0) return [];
  const studentIds = data.map((r) => r.student_id);
  const groupByStudent = new Map<number, number>();
  for (let i = 0; i < studentIds.length; i += 200) {
    const { data: memberships } = check(
      await supabase
        .from("group_members")
        .select("student_id, group_id")
        .eq("group_kind", "group")
        .in("student_id", studentIds.slice(i, i + 200)),
    );
    for (const m of memberships) groupByStudent.set(m.student_id, m.group_id);
  }
  return data.map((r) => ({
    studentId: r.student_id,
    firstName: r.first_name,
    lastName: r.last_name,
    isActive: r.is_active,
    groupId: groupByStudent.get(r.student_id) ?? null,
    rollCalls: r.roll_calls,
    unmarked: r.unmarked,
    counts: countsByMark(r.counts),
  }));
}
