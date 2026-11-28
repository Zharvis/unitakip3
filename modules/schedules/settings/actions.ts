"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { idField, optIdField, runAction, str, type ActionState } from "@/lib/action";
import * as season from "../season";
import * as schedulesSettings from "../settings";
import * as uniPlan from "../uni-plan";

export async function setActiveSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await schedulesSettings.setActiveSeason(supabase, optIdField(form, "season_id"));
    refresh();
  });
}

export async function setHolidayMode(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await schedulesSettings.setHolidayMode(supabase, form.get("on") === "true");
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
    await season.create(supabase, { name: str(form, "name"), sortOrder: str(form, "sort_order") });
    refresh();
  });
}

export async function deleteSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await season.remove(supabase, idField(form, "id"));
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
