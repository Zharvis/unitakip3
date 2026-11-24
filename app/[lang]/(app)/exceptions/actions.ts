"use server";

// The Exceptions' Server Actions, for every place staff add, edit or remove one: the student
// page, the student list's selection, the Upcoming Exceptions overview and the board. The
// exception form's fields go to the Exceptions module, which checks them.

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { idField, parseId, runAction, str, type ActionState } from "@/lib/action";
import * as exceptions from "@/modules/schedules/exceptions";
import type { Message } from "@/lib/i18n/core";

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
