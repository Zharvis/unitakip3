"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { UserError, idField, optIdField, optStr, parseId, runAction, str, type ActionState } from "@/lib/action";
import type { PlanEntry } from "@/modules/schedules/plan-entry";
import type { Message } from "@/lib/i18n/core";
import * as groups from "@/lib/groups";
import * as students from "@/lib/students";
import * as uniPlan from "@/modules/schedules/uni-plan";

export async function createStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  let id = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    id = await students.create(supabase, {
      firstName: str(form, "first_name"),
      lastName: str(form, "last_name"),
    });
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
    ({ added, skipped } = await students.createMany(supabase, String(form.get("list") ?? "")));
    refresh();
  });
  if (res?.error) return res;
  return { ok: true, notice: { key: "students.bulk.added", values: { added, skipped } } };
}

export async function updateStudent(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await students.update(supabase, idField(form, "id"), {
      firstName: str(form, "first_name"),
      lastName: str(form, "last_name"),
      notes: optStr(form, "notes"),
      isActive: form.get("is_active") === "on",
    });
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
    await students.remove(supabase, idField(form, "id"));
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
      // Adding to a Group moves each student out of their old one, all or nothing.
      const { count, group } =
        op === "add_group" ? await groups.join(supabase, groupId, ids) : await groups.leave(supabase, groupId, ids);
      const key = op === "add_group" ? "students.selection.addedToGroup" : "students.selection.removedFromGroup";
      notice = { key, values: { count, group: group.name } };
    } else if (op === "activate" || op === "deactivate") {
      const { supabase } = await requireAdmin();
      const count = await students.setActive(supabase, ids, op === "activate");
      const key = op === "activate" ? "students.selection.activated" : "students.selection.deactivated";
      notice = { key, values: { count } };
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
