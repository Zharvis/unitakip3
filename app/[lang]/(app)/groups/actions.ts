"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { UserError, check, idField, optStr, runAction, str, timeRange, weekday, weekdays, type ActionState } from "@/lib/action";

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

export async function addGroupEntries(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const times = timeRange(form);

    check(
      await supabase.from("group_schedule_entries").insert(
        weekdays(form).map((weekday) => ({
          group_id: idField(form, "group_id"),
          season_id: idField(form, "season_id"),
          weekday,
          ...times,
          location_id: idField(form, "location_id"),
          title: optStr(form, "title"),
        })),
      ),
    );
    refresh();
  });
}

export async function updateGroupEntry(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(
      await supabase
        .from("group_schedule_entries")
        .update({
          weekday: weekday(form),
          ...timeRange(form),
          location_id: idField(form, "location_id"),
          title: optStr(form, "title"),
        })
        .eq("id", idField(form, "id")),
    );
    refresh();
  });
}

export async function deleteGroupEntry(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("group_schedule_entries").delete().eq("id", idField(form, "id")));
    refresh();
  });
}
