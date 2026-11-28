"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { idField, optStr, runAction, str, type ActionState } from "@/lib/action";
import * as location from "../location";

function fields(form: FormData) {
  return {
    name: str(form, "name"),
    color: optStr(form, "color"),
  };
}

export async function createLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await location.create(supabase, fields(form));
    refresh();
  });
}

export async function updateLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await location.update(supabase, idField(form, "id"), fields(form));
    refresh();
  });
}

export async function deleteLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await location.remove(supabase, idField(form, "id"));
    refresh();
  });
}
