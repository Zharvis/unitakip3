"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { UserError, check, idArg, idField, optStr, runAction, str, type ActionState } from "@/lib/action";
import { parsePlanEntries, parsePlanEntry, type PlanEntry } from "@/lib/plan-entry";

export async function createGroup(_p: ActionState, form: FormData): Promise<ActionState> {
  let id = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    const { data } = check(
      await supabase
        .from("groups")
        .insert({ name: str(form, "name"), color: optStr(form, "color"), description: optStr(form, "description") })
        .select("id")
        .single(),
    );
    id = data.id;
  });
  if (res?.error) return res;
  redirect(`/groups/${id}`);
}

export async function updateGroup(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(
      await supabase
        .from("groups")
        .update({ name: str(form, "name"), color: optStr(form, "color"), description: optStr(form, "description") })
        .eq("id", idField(form, "id")),
    );
    refresh();
  });
}

export async function deleteGroup(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("groups").delete().eq("id", idField(form, "id")));
  });
  if (res?.error) return res;
  redirect("/groups");
}

export async function addMember(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    if (!str(form, "student_id")) throw new UserError("errors.pickStudent");
    const studentId = idField(form, "student_id");
    check(await supabase.from("group_members").insert({ group_id: idField(form, "group_id"), student_id: studentId }));
    refresh();
  });
}

export async function removeMember(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(
      await supabase
        .from("group_members")
        .delete()
        .eq("group_id", idField(form, "group_id"))
        .eq("student_id", idField(form, "student_id")),
    );
    refresh();
  });
}

// Called by PlanEditor with typed arguments (the owner bound on the page). Arguments come from the
// client, so they are validated again here.

export async function addGroupEntries(
  groupId: number,
  seasonId: number,
  entries: PlanEntry[],
  locationId: number | null,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const owner = { group_id: idArg(groupId), season_id: idArg(seasonId), location_id: idArg(locationId) };
    entries = parsePlanEntries(entries, { max: 7 });
    check(await supabase.from("group_schedule_entries").insert(entries.map((e) => ({ ...owner, ...e }))));
    refresh();
  });
}

export async function updateGroupEntry(id: number, entry: PlanEntry, locationId: number | null): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(
      await supabase
        .from("group_schedule_entries")
        .update({ ...parsePlanEntry(entry), location_id: idArg(locationId) })
        .eq("id", idArg(id)),
    );
    refresh();
  });
}

export async function deleteGroupEntry(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("group_schedule_entries").delete().eq("id", idArg(id)));
    refresh();
  });
}
