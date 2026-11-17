"use server";

import { refresh } from "next/cache";
import { isRole, requireAdmin } from "@/lib/auth";
import { UserError, check, runAction, str, type ActionState } from "@/lib/action";

export async function setRole(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase, staff } = await requireAdmin();
    const id = str(form, "id");
    const role = str(form, "role");
    if (!id || !isRole(role)) throw new UserError("errors.invalidRole");
    if (id === staff.id && role !== "admin") throw new UserError("errors.ownAdminRole");
    check(await supabase.from("profiles").update({ role }).eq("id", id).select("id").single());
    refresh();
  });
}
