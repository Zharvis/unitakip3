"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { UserError, check, idField, optStr, parseId, runAction, str, timeRange, weekday, weekdays, type ActionState } from "@/lib/action";
import { getSettings } from "@/lib/data";
import { localToDate } from "@/lib/time";
import { MAX_BULK_STUDENTS, nameKey, parseStudentList } from "@/lib/student-list";

export async function createStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  let id = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    const { data } = check(
      await supabase
        .from("students")
        .insert({
          first_name: str(form, "first_name"),
          last_name: str(form, "last_name"),
        })
        .select("id")
        .single(),
    );
    id = data.id;
  });
  if (res?.error) return res;
  redirect(`/students/${id}`);
}

/** Creates many students from a pasted list (see lib/student-list.ts). Existing names are skipped. */
export async function createStudents(_p: ActionState, form: FormData): Promise<ActionState> {
  let added = 0;
  let skipped = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    const { students, invalid, repeated } = parseStudentList(String(form.get("list") ?? ""));
    if (invalid.length) throw new UserError("errors.unreadableLines", { lines: invalid.join(", ") });
    if (students.length === 0) throw new UserError("errors.noStudentsInList");
    if (students.length > MAX_BULK_STUDENTS) throw new UserError("errors.tooManyStudents", { max: MAX_BULK_STUDENTS });

    const { data: existing } = check(await supabase.from("students").select("first_name, last_name"));
    const have = new Set(existing.map((s) => nameKey(s.first_name, s.last_name)));
    const fresh = students.filter((s) => !have.has(nameKey(s.first_name, s.last_name)));

    if (fresh.length) {
      // One insert, so the list is added completely or not at all.
      check(await supabase.from("students").insert(fresh.map(({ first_name, last_name }) => ({ first_name, last_name }))));
    }
    added = fresh.length;
    skipped = students.length - fresh.length + repeated.length;
    refresh();
  });
  if (res?.error) return res;
  return { ok: true, notice: { key: "students.bulk.added", values: { added, skipped } } };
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
          notes: optStr(form, "notes"),
          is_active: form.get("is_active") === "on",
        })
        .eq("id", idField(form, "id")),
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
        .eq("id", idField(form, "id")),
    );
    refresh();
  });
}

export async function deleteStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("students").delete().eq("id", idField(form, "id")));
  });
  if (res?.error) return res;
  redirect("/students");
}

// ── Uni plan (entries are always at the Uni location) ─────────

export async function addPlanEntries(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const times = timeRange(form);

    check(
      await supabase.from("student_schedule_entries").insert(
        weekdays(form).map((weekday) => ({
          student_id: idField(form, "student_id"),
          weekday,
          ...times,
          title: optStr(form, "title"),
        })),
      ),
    );
    refresh();
  });
}

export async function updatePlanEntry(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(
      await supabase
        .from("student_schedule_entries")
        .update({ weekday: weekday(form), ...timeRange(form), title: optStr(form, "title") })
        .eq("id", idField(form, "id")),
    );
    refresh();
  });
}

export async function deletePlanEntry(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("student_schedule_entries").delete().eq("id", idField(form, "id")));
    refresh();
  });
}

export async function clearPlan(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("student_schedule_entries").delete().eq("student_id", idField(form, "student_id")));
    refresh();
  });
}

// ── One-off exceptions ────────────────────────────────────────

export async function addException(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const { timezone } = await getSettings(supabase);
    let startsAt: Date, endsAt: Date;
    try {
      startsAt = localToDate(str(form, "starts_at"), timezone);
      endsAt = localToDate(str(form, "ends_at"), timezone);
    } catch {
      throw new UserError("errors.invalidDateTime");
    }
    if (startsAt >= endsAt) throw new UserError("errors.endAfterStart");

    check(
      await supabase.from("student_exceptions").insert({
        student_id: idField(form, "student_id"),
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        location_id: idField(form, "location_id"),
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
    check(await supabase.from("student_exceptions").delete().eq("id", idField(form, "id")));
    refresh();
  });
}

// ── Group membership ──────────────────────────────────────────

export async function setStudentGroups(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const studentId = idField(form, "student_id");
    const wanted = new Set(
      form.getAll("group_id").map((v) => {
        const id = parseId(v);
        if (id === null) throw new UserError("errors.invalidGroup");
        return id;
      }),
    );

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
