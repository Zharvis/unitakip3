"use server";

import { refresh } from "next/cache";
import { optIdField, runAction, str, type ActionState } from "@/lib/action";
import { requireSystemAdmin } from "@/lib/auth";
import * as system from "@/lib/system";

/** Creates a new Facility with atomic Core & Module default seeds or a one-time settings copy (`system_admin` only). */
export async function createFacilityAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireSystemAdmin();
    await system.createFacility(supabase, {
      name: str(form, "name"),
      sourceFacilityId: optIdField(form, "source_facility_id"),
    });
    refresh();
  });
}
