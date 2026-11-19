"use server";

import { refresh } from "next/cache";
import { isRole, requireAdmin } from "@/lib/auth";
import { UserError, check, optIdField, runAction, str, type ActionState } from "@/lib/action";

export async function setRole(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase, staff } = await requireAdmin();
    const id = str(form, "id");
    const role = str(form, "role");
    if (!id || !isRole(role)) throw new UserError("errors.invalidRole");
    if (id === staff.id && role !== "admin") throw new UserError("errors.ownAdminRole");
    // A Student account is linked to one Student; the database clears the link for other roles.
    const student_id = role === "student" ? optIdField(form, "student_id") : null;
    // An unlinked Student account would just sit in the waiting room.
    if (role === "student" && student_id === null) throw new UserError("errors.pickStudent");
    const res = await supabase.from("profiles").update({ role, student_id }).eq("id", id).select("id").single();
    if (res.error?.code === "23505") throw new UserError("errors.studentAlreadyLinked");
    if (res.error?.code === "23514") throw new UserError("errors.studentInactive");
    check(res);
    refresh();
  });
}
