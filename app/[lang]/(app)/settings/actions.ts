"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { UserError, check, idField, optIdField, runAction, str, throwFor, type ActionState } from "@/lib/action";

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

/**
 * Sets "Uni plans expected from" (a "YYYY-MM-DD" `date`), or clears it when `date` is empty:
 * Uni plans not changed since that day are out of date (lib/needs-attention.ts, `isOutOfDate`).
 */
export async function setUniPlansExpectedFrom(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    const date = str(form, "date");
    if (date !== "" && !isIsoDate(date)) throw new UserError("errors.invalidDate");
    check(await supabase.from("app_settings").update({ uni_plans_expected_from: date || null }).eq("id", true));
    refresh();
  });
}

/** A real calendar day as "YYYY-MM-DD". */
function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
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

/** Renames a Season in place. Its plans and its place as Active season stay: they refer to its id. */
export async function renameSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    const name = str(form, "name");
    if (!name) throw new UserError("errors.nameRequired");
    const { data, error } = await supabase.from("seasons").update({ name }).eq("id", idField(form, "id")).select("id");
    throwFor(error, { "23505": "errors.seasonNameTaken", "23514": "errors.nameRequired" });
    if (!data?.length) throw new UserError("errors.invalidSelection");
    refresh();
  });
}

/** Moves a Season one place up or down in the order that Season tabs and selects follow. */
export async function moveSeason(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    const { error } = await supabase.rpc("move_season", {
      p_season: idField(form, "id"),
      p_up: str(form, "direction") === "up",
    });
    throwFor(error, { "22023": "errors.invalidSelection" });
    refresh();
  });
}
