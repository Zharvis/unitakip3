"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { UserError, check, idArg, idField, optIdField, optStr, parseId, runAction, str, type ActionState } from "@/lib/action";
import { parsePlanEntries, parsePlanEntry, type PlanEntry } from "@/lib/plan-entry";
import { getSettings } from "@/lib/data";
import { localToDate } from "@/lib/time";
import type { Message } from "@/lib/i18n/core";
import { membershipChange } from "@/lib/membership";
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

// ── Bulk actions on selected students ─────────────────────────

/**
 * Applies one action (the submit button's `op`) to every checked `student_id`:
 * add_group / remove_group (staff, needs `group_id`; adding to a Group moves the student out of
 * their old Group), activate / deactivate (admins).
 */
export async function bulkUpdateStudents(_p: ActionState, form: FormData): Promise<ActionState> {
  let notice: Message | undefined;
  const res = await runAction(async () => {
    const op = str(form, "op");
    const ids = [
      ...new Set(
        form.getAll("student_id").map((v) => {
          const id = parseId(v);
          if (id === null) throw new UserError("errors.invalidSelection");
          return id;
        }),
      ),
    ];
    if (ids.length === 0) throw new UserError("errors.pickStudents");

    if (op === "add_group" || op === "remove_group") {
      const { supabase } = await requireStaff();
      if (!str(form, "group_id")) throw new UserError("errors.pickGroup");
      const groupId = idField(form, "group_id");
      const { data: group } = check(await supabase.from("groups").select("name, kind").eq("id", groupId).single());
      let count: number;
      if (op === "add_group" && group.kind === "group") {
        // A student has at most one Group, so adding them to a Group moves them out of their old one.
        const moved = await Promise.all(
          ids.map((p_student) => supabase.rpc("set_student_group", { p_student, p_group: groupId }).then(check)),
        );
        count = moved.filter((r) => r.data).length;
      } else {
        const { data: changed } = check(
          op === "add_group"
            ? await supabase
                .from("group_members")
                .upsert(ids.map((student_id) => ({ group_id: groupId, student_id })), { ignoreDuplicates: true })
                .select("student_id")
            : await supabase.from("group_members").delete().eq("group_id", groupId).in("student_id", ids).select("student_id"),
        );
        count = changed.length;
      }
      const key = op === "add_group" ? "students.selection.addedToGroup" : "students.selection.removedFromGroup";
      notice = { key, values: { count, group: group.name } };
    } else if (op === "activate" || op === "deactivate") {
      const { supabase } = await requireAdmin();
      const { data: changed } = check(
        await supabase.from("students").update({ is_active: op === "activate" }).in("id", ids).select("id"),
      );
      const key = op === "activate" ? "students.selection.activated" : "students.selection.deactivated";
      notice = { key, values: { count: changed.length } };
    } else {
      throw new UserError("errors.invalidSelection");
    }
    refresh();
  });
  return res?.error ? res : { ok: true, notice };
}

// ── Uni plan (entries are always at the Uni location) ─────────

// Called by PlanEditor with typed arguments (the owner bound on the page). Arguments come from the
// client, so they are validated again here.

export async function addPlanEntries(studentId: number, entries: PlanEntry[]): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const student_id = idArg(studentId);
    entries = parsePlanEntries(entries, { max: 7 });
    check(await supabase.from("student_schedule_entries").insert(entries.map((e) => ({ student_id, ...e }))));
    refresh();
  });
}

export async function updatePlanEntry(id: number, entry: PlanEntry): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("student_schedule_entries").update(parsePlanEntry(entry)).eq("id", idArg(id)));
    refresh();
  });
}

export async function deletePlanEntry(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("student_schedule_entries").delete().eq("id", idArg(id)));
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

// ── Group and Club membership ─────────────────────────────────

/** Sets the student's one Group (moving them out of the old one), or clears it when none is picked. */
export async function setStudentGroup(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(
      await supabase.rpc("set_student_group", {
        p_student: idField(form, "student_id"),
        p_group: optIdField(form, "group_id"),
      }),
    );
    refresh();
  });
}

/** Saves the Clubs section of the student page. Group memberships are left alone. */
export async function setStudentClubs(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const studentId = idField(form, "student_id");
    const wanted = form.getAll("group_id").map((v) => {
      const id = parseId(v);
      if (id === null) throw new UserError("errors.invalidGroup");
      return id;
    });

    const [{ data: offered }, { data: current }] = await Promise.all([
      supabase.from("groups").select("id").eq("kind", "club").then(check),
      supabase.from("group_members").select("group_id").eq("student_id", studentId).then(check),
    ]);
    const { add, remove } = membershipChange({
      offered: offered.map((g) => g.id),
      have: current.map((r) => r.group_id),
      wanted,
    });

    if (add.length) {
      check(await supabase.from("group_members").insert(add.map((group_id) => ({ group_id, student_id: studentId }))));
    }
    if (remove.length) {
      check(await supabase.from("group_members").delete().eq("student_id", studentId).in("group_id", remove));
    }
    refresh();
  });
}
