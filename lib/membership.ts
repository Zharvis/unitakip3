import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, check } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import type { GroupKind } from "@/lib/group-kind";

/**
 * What saving the student page's Clubs section changes. (Its Groups section is a single picker
 * that calls `set_student_group`, so only Clubs use this.) Only the `offered` ids (the Clubs) are
 * touched: memberships outside them, such as the student's Group, stay, and checking an id the
 * section doesn't offer is rejected.
 */
export function membershipChange({
  offered,
  have,
  wanted,
}: {
  offered: number[];
  have: number[];
  wanted: number[];
}): { add: number[]; remove: number[] } {
  const inSection = new Set(offered);
  const want = new Set(wanted);
  for (const id of want) if (!inSection.has(id)) throw new UserError("errors.invalidClub");
  const current = new Set(have.filter((id) => inSection.has(id)));
  return {
    add: [...want].filter((id) => !current.has(id)),
    remove: [...current].filter((id) => !want.has(id)),
  };
}

/**
 * Adds students to a Group or a Club and returns how many of them changed. A student has at most
 * one Group, so adding them to a Group moves them out of their old one (`set_student_group`, one
 * call per student); a Club just gains the members it didn't have.
 *
 * Moving into a Group is not atomic across students: if one call fails, the others still run, the
 * students moved so far stay moved, and the first error is thrown, so the caller reports a failure.
 */
export async function addToGroup(
  supabase: SupabaseClient<Database>,
  group: { id: number; kind: GroupKind },
  studentIds: number[],
): Promise<number> {
  if (group.kind === "club") {
    const { data } = check(
      await supabase
        .from("group_members")
        .upsert(studentIds.map((student_id) => ({ group_id: group.id, student_id })), { ignoreDuplicates: true })
        .select("student_id"),
    );
    return data.length;
  }
  const results = await Promise.allSettled(
    studentIds.map((p_student) => supabase.rpc("set_student_group", { p_student, p_group: group.id }).then(check)),
  );
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  return results.filter((r) => r.status === "fulfilled" && r.value.data).length;
}
