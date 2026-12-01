"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { runAction, str, type ActionState } from "@/lib/action";
import * as schedulesSettings from "../settings";
import * as uniPlan from "../uni-plan";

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
