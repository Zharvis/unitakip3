"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { check, optStr, runAction, str, type ActionState } from "@/lib/action";
import { normalizeTime } from "@/lib/time";

export async function createGroup(_p: ActionState, form: FormData): Promise<ActionState> {
  let id = "";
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
        .eq("id", str(form, "id")),
    );
    refresh();
  });
}

export async function deleteGroup(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("groups").delete().eq("id", str(form, "id")));
  });
  if (res?.error) return res;
  redirect("/groups");
}

export async function addMember(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const studentId = str(form, "student_id");
    if (!studentId) throw new Error("Pick a student.");
    check(await supabase.from("group_members").insert({ group_id: str(form, "group_id"), student_id: studentId }));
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
        .eq("group_id", str(form, "group_id"))
        .eq("student_id", str(form, "student_id")),
    );
    refresh();
  });
}

export async function addGroupEntries(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const weekdays = form.getAll("weekday").map(Number).filter((n) => n >= 1 && n <= 7);
    if (weekdays.length === 0) throw new Error("Pick at least one weekday.");
    const start = normalizeTime(str(form, "start_time"));
    const end = normalizeTime(str(form, "end_time"));
    if (!start || !end) throw new Error("Enter times as HH:mm (24h).");
    if (start >= end) throw new Error("End time must be after start time.");

    check(
      await supabase.from("group_schedule_entries").insert(
        weekdays.map((weekday) => ({
          group_id: str(form, "group_id"),
          season_id: str(form, "season_id"),
          weekday,
          start_time: start,
          end_time: end,
          location_id: str(form, "location_id"),
          title: optStr(form, "title"),
        })),
      ),
    );
    refresh();
  });
}

export async function deleteGroupEntry(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("group_schedule_entries").delete().eq("id", str(form, "id")));
    refresh();
  });
}
