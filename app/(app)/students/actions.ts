"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { check, optStr, runAction, str, type ActionState } from "@/lib/action";
import { getSettings } from "@/lib/data";
import { localToDate } from "@/lib/time";

export async function createStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  let id = "";
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    const { data } = check(
      await supabase
        .from("students")
        .insert({
          first_name: str(form, "first_name"),
          last_name: str(form, "last_name"),
          class_label: optStr(form, "class_label"),
        })
        .select("id")
        .single(),
    );
    id = data.id;
  });
  if (res?.error) return res;
  redirect(`/students/${id}`);
}

export async function updateStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(
      await supabase
        .from("students")
        .update({
          first_name: str(form, "first_name"),
          last_name: str(form, "last_name"),
          class_label: optStr(form, "class_label"),
          notes: optStr(form, "notes"),
          is_active: form.get("is_active") === "on",
        })
        .eq("id", str(form, "id")),
    );
    refresh();
  });
}

export async function setOutsidePaused(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(
      await supabase
        .from("students")
        .update({ outside_paused: form.get("paused") === "true" })
        .eq("id", str(form, "id")),
    );
    refresh();
  });
}

export async function deleteStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("students").delete().eq("id", str(form, "id")));
  });
  if (res?.error) return res;
  redirect("/students");
}

// ── Weekly plan ────────────────────────────────────────────────

export async function addPlanEntries(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const weekdays = form.getAll("weekday").map(Number).filter((n) => n >= 1 && n <= 7);
    if (weekdays.length === 0) throw new Error("Pick at least one weekday.");
    const start = str(form, "start_time");
    const end = str(form, "end_time");
    if (!start || !end || start >= end) throw new Error("End time must be after start time.");

    check(
      await supabase.from("student_schedule_entries").insert(
        weekdays.map((weekday) => ({
          student_id: str(form, "student_id"),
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

export async function deletePlanEntry(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("student_schedule_entries").delete().eq("id", str(form, "id")));
    refresh();
  });
}

export async function clearPlan(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("student_schedule_entries").delete().eq("student_id", str(form, "student_id")));
    refresh();
  });
}

// ── One-off exceptions ────────────────────────────────────────

export async function addException(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const { timezone } = await getSettings(supabase);
    const startsAt = localToDate(str(form, "starts_at"), timezone);
    const endsAt = localToDate(str(form, "ends_at"), timezone);
    if (startsAt >= endsAt) throw new Error("End must be after start.");

    check(
      await supabase.from("student_exceptions").insert({
        student_id: str(form, "student_id"),
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        location_id: str(form, "location_id"),
        title: str(form, "title"),
        note: optStr(form, "note"),
      }),
    );
    refresh();
  });
}

export async function deleteException(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("student_exceptions").delete().eq("id", str(form, "id")));
    refresh();
  });
}

// ── Group membership ──────────────────────────────────────────

export async function setStudentGroups(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const studentId = str(form, "student_id");
    const wanted = new Set(form.getAll("group_id").map(String));

    const { data: current } = check(
      await supabase.from("group_members").select("group_id").eq("student_id", studentId),
    );
    const have = new Set(current.map((r) => r.group_id));

    const toAdd = [...wanted].filter((g) => !have.has(g));
    const toRemove = [...have].filter((g) => !wanted.has(g));

    if (toAdd.length) {
      check(await supabase.from("group_members").insert(toAdd.map((group_id) => ({ group_id, student_id: studentId }))));
    }
    if (toRemove.length) {
      check(
        await supabase.from("group_members").delete().eq("student_id", studentId).in("group_id", toRemove),
      );
    }
    refresh();
  });
}
