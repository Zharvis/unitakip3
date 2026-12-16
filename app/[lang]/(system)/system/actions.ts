"use server";

import { refresh } from "next/cache";
import { runAction, str, type ActionState } from "@/lib/action";
import { requireSystemAdmin } from "@/lib/auth";
import * as system from "@/lib/system";

/** Creates a new Facility with atomic Core & Module default seeds (`system_admin` only). */
export async function createFacilityAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireSystemAdmin();
    await system.createFacility(supabase, str(form, "name"));
    refresh();
  });
}
