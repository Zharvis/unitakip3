"use server";

import { refresh } from "next/cache";
import { requireFacilityAdmin } from "@/lib/auth";
import { idField, runAction, type ActionState } from "@/lib/action";
import * as holiday from "../holiday";

export async function createHolidayPeriod(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await holiday.add(supabase, form);
    refresh();
  });
}

export async function updateHolidayPeriod(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await holiday.update(supabase, idField(form, "id"), form);
    refresh();
  });
}

export async function deleteHolidayPeriod(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await holiday.remove(supabase, idField(form, "id"));
    refresh();
  });
}
