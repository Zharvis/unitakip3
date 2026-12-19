"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireFacilityAdmin, requireStaff } from "@/lib/auth";
import { UserError, idArg, idField, optIdField, optStr, parseId, runAction, str, type ActionState } from "@/lib/action";
import type { Message } from "@/lib/i18n/core";
import * as groups from "@/lib/groups";
import * as students from "@/lib/students";

// The Core actions on Students: the Student itself and its Group and Club memberships. Schedules'
// actions on a Student's Uni plan are in ./plan-actions.

/** Creates one Student; the admin stays on the student list. */
export async function createStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await students.create(supabase, {
      firstName: str(form, "first_name"),
      lastName: str(form, "last_name"),
    });
    refresh();
  });
}

/** Creates many students from a pasted list (see lib/student-list.ts). Existing names are skipped. */
export async function createStudents(_p: ActionState, form: FormData): Promise<ActionState> {
  let added = 0;
  let skipped = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    ({ added, skipped } = await students.createMany(supabase, String(form.get("list") ?? "")));
    refresh();
  });
  if (res?.error) return res;
  return { ok: true, notice: { key: "students.bulk.added", values: { added, skipped } } };
}

export async function updateStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await students.update(supabase, idField(form, "id"), {
      firstName: str(form, "first_name"),
      lastName: str(form, "last_name"),
      notes: optStr(form, "notes"),
      isActive: form.get("is_active") === "on",
    });
    refresh();
  });
}

export async function deleteStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await students.remove(supabase, idField(form, "id"));
  });
  if (res?.error) return res;
  redirect("/students");
}

// ── Bulk actions on selected students ─────────────────────────

/** What `bulkUpdateStudents` answers; a removal from a Group or Club carries what its Undo puts back. */
export type BulkResult = ActionState & { undo?: { groupId: number; studentIds: number[]; notice: Message } };

/**
 * Applies one action (the submit button's `op`) to every checked `student_id`:
 * add_group / remove_group (staff, needs `group_id`; adding to a Group moves the student out of
 * their old Group), activate / deactivate (admins).
 */
export async function bulkUpdateStudents(_p: ActionState, form: FormData): Promise<BulkResult> {
  let notice: Message | undefined;
  let undo: BulkResult["undo"];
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
      // Adding to a Group moves each student out of their old one, all or nothing.
      if (op === "add_group") {
        const { count, group } = await groups.join(supabase, groupId, ids);
        notice = { key: "students.selection.addedToGroup", values: { count, group: group.name } };
      } else {
        const { count, group, studentIds } = await groups.leave(supabase, groupId, ids);
        const removed: Message = { key: "students.selection.removedFromGroup", values: { count, group: group.name } };
        // A removal is said in a toast that offers Undo; removing nobody is said in the form.
        if (count > 0) undo = { groupId: group.id, studentIds, notice: removed };
        else notice = removed;
      }
    } else if (op === "activate" || op === "deactivate") {
      const { supabase } = await requireFacilityAdmin();
      const count = await students.setActive(supabase, ids, op === "activate");
      const key = op === "activate" ? "students.selection.activated" : "students.selection.deactivated";
      notice = { key, values: { count } };
    } else {
      throw new UserError("errors.invalidSelection");
    }
    refresh();
  });
  return res?.error ? res : { ok: true, notice, undo };
}

/** Undo after removing students from a Group or Club with `bulkUpdateStudents`: they join it again. */
export async function restoreGroupMembers(groupId: number, studentIds: number[]): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    if (!Array.isArray(studentIds)) throw new UserError("errors.invalidSelection");
    await groups.join(supabase, idArg(groupId), studentIds);
    refresh();
  });
}

// ── Group and Club membership ─────────────────────────────────

/** Sets the student's one Group (moving them out of the old one), or clears it when none is picked. */
export async function setStudentGroup(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groups.setGroup(supabase, idField(form, "student_id"), optIdField(form, "group_id"));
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
    await groups.setClubs(supabase, idField(form, "student_id"), clubIds);
    refresh();
  });
}
