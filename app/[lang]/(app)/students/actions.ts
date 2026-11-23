"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { UserError, check, idField, optIdField, optStr, parseId, runAction, str, type ActionState } from "@/lib/action";
import * as exceptions from "@/lib/exceptions";
import type { PlanEntry } from "@/lib/plan-entry";
import type { Message } from "@/lib/i18n/core";
import * as membership from "@/lib/membership";
import * as uniPlan from "@/lib/uni-plan";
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
    await uniPlan.setOutsidePaused(supabase, idField(form, "id"), form.get("paused") === "true");
    refresh();
  });
}

/** Sets the Student's Travel time from the `travel_minutes` field; empty clears it. */
export async function setTravelTime(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const raw = str(form, "travel_minutes");
    // Anything but whole digits goes through as text, for the module to reject.
    const minutes = raw === "" ? null : /^\d+$/.test(raw) ? Number(raw) : raw;
    await uniPlan.setTravelTime(supabase, idField(form, "id"), minutes);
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
      const { data: group } = check(await supabase.from("groups").select("id, name, kind").eq("id", groupId).single());
      // Adding to a Group moves each student out of their old one, all or nothing.
      const count =
        op === "add_group" ? await membership.join(supabase, group, ids) : await membership.leave(supabase, groupId, ids);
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
// client: the Uni plan module checks them.

export async function addPlanEntries(studentId: number, entries: PlanEntry[]): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.add(supabase, studentId, entries);
    refresh();
  });
}

export async function updatePlanEntry(id: number, entry: PlanEntry): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.update(supabase, id, entry);
    refresh();
  });
}

export async function deletePlanEntry(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.remove(supabase, id);
    refresh();
  });
}

export async function clearPlan(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.clear(supabase, idField(form, "student_id"));
    refresh();
  });
}

// ── One-off exceptions ────────────────────────────────────────

// The exception form's fields go to the Exceptions module, which checks them.

/** Adds an Exception for the form's `student_id`. */
export async function addException(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await exceptions.add(supabase, idField(form, "student_id"), exceptions.fieldsFromForm(form));
    refresh();
  });
}

/**
 * Gives each Student in the form's `student_ids` (comma-separated, from the student list's
 * selection) their own Exception; inactive ones are skipped.
 */
export async function addExceptionForStudents(_p: ActionState, form: FormData): Promise<ActionState> {
  let notice: Message | undefined;
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    // A malformed id goes through as text, for the module to reject.
    const ids = str(form, "student_ids")
      .split(",")
      .filter(Boolean)
      .map((v) => parseId(v.trim()) ?? v);
    const { added, skipped } = await exceptions.add(supabase, ids, exceptions.fieldsFromForm(form));
    notice = { key: "students.selection.exception.added", values: { added, skipped } };
    refresh();
  });
  return res?.error ? res : { ok: true, notice };
}

/** Changes the Exception with the form's `id`. */
export async function editException(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await exceptions.edit(supabase, idField(form, "id"), exceptions.fieldsFromForm(form));
    refresh();
  });
}

export async function deleteException(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await exceptions.remove(supabase, idField(form, "id"));
    refresh();
  });
}

// ── Group and Club membership ─────────────────────────────────

/** Sets the student's one Group (moving them out of the old one), or clears it when none is picked. */
export async function setStudentGroup(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await membership.setGroup(supabase, idField(form, "student_id"), optIdField(form, "group_id"));
    refresh();
  });
}

/** Saves the Clubs section of the student page. Group memberships are left alone. */
export async function setStudentClubs(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const clubIds = form.getAll("group_id").map((v) => {
      const id = parseId(v);
      if (id === null) throw new UserError("errors.invalidClub");
      return id;
    });
    await membership.setClubs(supabase, idField(form, "student_id"), clubIds);
    refresh();
  });
}
