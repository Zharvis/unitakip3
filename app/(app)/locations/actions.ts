"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { check, optStr, runAction, str, type ActionState } from "@/lib/action";
import type { Database } from "@/lib/database.types";

type Kind = Database["public"]["Enums"]["location_kind"];

function fields(form: FormData) {
  const kind = str(form, "kind");
  if (kind !== "internal" && kind !== "external") throw new Error("Invalid location type.");
  return {
    name: str(form, "name"),
    kind: kind as Kind,
    address: optStr(form, "address"),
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
    check(await supabase.from("locations").update(fields(form)).eq("id", str(form, "id")));
    refresh();
  });
}

export async function setDefaultLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    // Clear the old default first: the unique index allows only one.
    check(await supabase.from("locations").update({ is_default: false }).eq("is_default", true));
    check(await supabase.from("locations").update({ is_default: true }).eq("id", str(form, "id")));
    refresh();
  });
}

export async function deleteLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("locations").delete().eq("id", str(form, "id")));
    refresh();
  });
}
