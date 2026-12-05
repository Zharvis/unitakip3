"use server";

// The Exceptions' Server Actions, for every place staff add, edit or remove one: the student
// page, the Upcoming Exceptions overview and the board. The
// exception form's fields go to the Exceptions module, which checks them.

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { idField, runAction, type ActionState } from "@/lib/action";
import * as exceptions from "@/modules/schedules/exceptions";

/** Adds an Exception for the form's `student_id`. */
export async function addException(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await exceptions.add(supabase, idField(form, "student_id"), exceptions.fieldsFromForm(form));
    refresh();
  });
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
