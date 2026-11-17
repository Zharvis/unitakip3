"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { UserError, check, idField, optIdField, runAction, str, type ActionState } from "@/lib/action";

export async function setActiveSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("app_settings").update({ active_season_id: optIdField(form, "season_id") }).eq("id", true));
    refresh();
  });
}

export async function setHolidayMode(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("app_settings").update({ holiday_mode: form.get("on") === "true" }).eq("id", true));
    refresh();
  });
}

export async function setTimezone(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("app_settings").update({ timezone: str(form, "timezone") }).eq("id", true));
    refresh();
  });
}

export async function createSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(
      await supabase
        .from("seasons")
        .insert({ name: str(form, "name"), sort_order: Number(str(form, "sort_order") || 0) }),
    );
    refresh();
  });
}

export async function deleteSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("seasons").delete().eq("id", idField(form, "id")));
    refresh();
  });
}

export async function setRole(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase, staff } = await requireAdmin();
    const id = str(form, "id");
    const role = str(form, "role");
    if (role !== "admin" && role !== "teacher") throw new UserError("errors.invalidRole");
    if (id === staff.id && role !== "admin") throw new UserError("errors.ownAdminRole");
    check(await supabase.from("profiles").update({ role }).eq("id", id));
    refresh();
  });
}
