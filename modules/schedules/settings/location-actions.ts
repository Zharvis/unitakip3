"use server";

import { refresh } from "next/cache";
import { requireFacilityAdmin } from "@/lib/auth";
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
    const { supabase } = await requireFacilityAdmin();
    await location.create(supabase, fields(form));
    refresh();
  });
}

export async function updateLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await location.update(supabase, idField(form, "id"), fields(form));
    refresh();
  });
}

export async function deleteLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await location.remove(supabase, idField(form, "id"));
    refresh();
  });
}
