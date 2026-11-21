"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { check, idField, optStr, runAction, str, type ActionState } from "@/lib/action";

function fields(form: FormData) {
  return {
    name: str(form, "name"),
    color: optStr(form, "color"),
  };
}

export async function createLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("locations").insert(fields(form)));
    refresh();
  });
}

export async function updateLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("locations").update(fields(form)).eq("id", idField(form, "id")));
    refresh();
  });
}

export async function deleteLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("locations").delete().eq("id", idField(form, "id")));
    refresh();
  });
}
