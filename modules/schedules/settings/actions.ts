"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { check, idField, optIdField, runAction, str, type ActionState } from "@/lib/action";
import * as season from "../season";
import * as uniPlan from "../uni-plan";

export async function setActiveSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("schedules_settings").update({ active_season_id: optIdField(form, "season_id") }).eq("id", 1));
    refresh();
  });
}

export async function setHolidayMode(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    check(await supabase.from("schedules_settings").update({ holiday_mode: form.get("on") === "true" }).eq("id", 1));
    refresh();
  });
}

/** Sets "Uni plans expected from" (a "YYYY-MM-DD" `date`), or clears it when `date` is empty. */
export async function setUniPlansExpectedFrom(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await uniPlan.setExpectedFrom(supabase, str(form, "date"));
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

export async function renameSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await season.rename(supabase, idField(form, "id"), str(form, "name"));
    refresh();
  });
}

export async function moveSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await season.move(supabase, idField(form, "id"), str(form, "direction") === "up");
    refresh();
  });
}
